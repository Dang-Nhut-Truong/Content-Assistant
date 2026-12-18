import type { CaptionStatus, Prisma, TranslationKind } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { badRequest, HttpError, notFound } from '../../utils/http-error.js';
import { slugify } from '../../utils/url.js';
import { generateJson, type ProviderId } from '../ai/ai.service.js';
import { AiError } from '../ai/ai.types.js';
import { logHistory, recomputeStatus } from '../workflow/workflow.service.js';
import { DeeplError, deeplConfigured, deeplTranslate } from './deepl.service.js';
import {
  ARTICLE_SCHEMA,
  ARTICLE_SYSTEM,
  articlePrompt,
  CAPTION_SCHEMA,
  captionPrompt,
  captionSystem,
  type ArticleMode,
} from './translation.prompts.js';

async function nextVersion(postId: string, kind: TranslationKind) {
  const last = await prisma.translation.findFirst({ where: { postId, kind }, orderBy: { version: 'desc' }, select: { version: true } });
  return (last?.version ?? 0) + 1;
}

function aiFailure(err: unknown): HttpError {
  if (err instanceof AiError) {
    const status =
      err.kind === 'not_configured' ? 503 : err.kind === 'timeout' ? 504 : err.kind === 'quota' ? 429 : err.kind === 'truncated' ? 422 : 502;
    return new HttpError(status, err.message, { kind: err.kind }, `AI_${err.kind.toUpperCase()}`);
  }
  return new HttpError(502, `Translation failed: ${(err as Error).message}`, undefined, 'AI_PROVIDER_ERROR');
}

const isConfigError = (err: unknown) => err instanceof AiError && err.kind === 'not_configured';

const paragraphs = (t: string) => t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).length;

/**
 * A model can return a well-formed reply that silently drops the end of a long text. Flag a result
 * that is much shorter than the original or has lost paragraphs, so the editor checks it before approving.
 */
export function completenessWarning(original: string, translated: string): string | null {
  const src = original.trim();
  const out = translated.trim();
  if (src.length < 200) return null;
  const ratio = out.length / src.length;
  const srcParas = paragraphs(src);
  const outParas = paragraphs(out);
  const problems: string[] = [];
  if (ratio < 0.6) problems.push(`it is only ${Math.round(ratio * 100)}% as long as the original`);
  if (srcParas >= 4 && outParas < srcParas * 0.7) problems.push(`it has ${outParas} of ${srcParas} paragraphs`);
  return problems.length ? `The translation may be incomplete: ${problems.join(' and ')}. Compare it with the original before approving.` : null;
}

// ─── Caption ────────────────────────────────────────────────

interface CaptionResult {
  text: string;
  notes: string;
  provider: string;
  model: string;
  durationMs: number;
}

export type AiEngine = 'ai' | ProviderId;
export type CaptionEngine = AiEngine | 'deepl';
const providerOf = (engine: AiEngine): ProviderId | undefined => (engine === 'ai' ? undefined : engine);

/** Translates with the engine the user picked: the AI provider or DeepL. No silent switching. */
async function produceCaption(
  engine: CaptionEngine,
  caption: string,
  sourceLanguage: string,
  target: string,
  instructions?: string | null,
): Promise<CaptionResult> {
  if (engine === 'deepl') {
    if (!deeplConfigured()) throw new AiError('DeepL is not configured. Set DEEPL_API_KEY in backend/.env and restart the server.', 'not_configured');
    try {
      const d = await deeplTranslate(caption, { targetLanguage: target, sourceLanguage });
      const ignored = instructions ? ' Editor instructions are not supported by DeepL and were ignored.' : '';
      return { text: d.text, notes: `Machine translation by DeepL.${ignored}`, provider: 'deepl', model: d.model, durationMs: d.durationMs };
    } catch (err) {
      const status = err instanceof DeeplError ? err.status : undefined;
      if (status === 456 || status === 429) throw new AiError(`${(err as Error).message}. Choose another engine in "Translate with" or wait until the DeepL quota resets.`, 'quota');
      throw new AiError((err as Error).message, 'provider_error');
    }
  }
  const r = await generateJson(
    {
      system: captionSystem(target),
      prompt: captionPrompt(caption, sourceLanguage, instructions, target),
      schema: CAPTION_SCHEMA,
      schemaName: 'caption_translation',
      maxTokens: 8000,
    },
    providerOf(engine),
  );
  return { text: r.data.translation, notes: r.data.translatorNotes, provider: r.provider, model: r.model, durationMs: r.durationMs };
}

export async function translateCaption(
  postId: string,
  opts: { instructions?: string | null; sourceLanguage?: string; targetLanguage?: string; engine?: CaptionEngine },
  userId?: string,
) {
  const target = opts.targetLanguage ?? 'fi';
  const targetLanguage = target === 'fi' ? 'fi-FI' : target;
  const post = await prisma.contentPost.findUnique({ where: { id: postId } });
  if (!post) throw notFound('Post');
  const sourceLanguage = opts.sourceLanguage ?? post.originalLanguage;
  // PENDING only means "queued": restore to NONE if this attempt does not produce a translation
  const previousStatus: CaptionStatus = post.captionStatus === 'PENDING' ? 'NONE' : post.captionStatus;
  const version = await nextVersion(postId, 'CAPTION');

  await prisma.contentPost.update({ where: { id: postId }, data: { captionStatus: 'PENDING' } });
  await recomputeStatus(postId, userId);

  try {
    const result = await produceCaption(opts.engine ?? 'ai', post.originalCaption, sourceLanguage, target, opts.instructions);
    const warning = completenessWarning(post.originalCaption, result.text);
    const translation = await prisma.translation.create({
      data: {
        postId,
        kind: 'CAPTION',
        version,
        status: 'DRAFT',
        sourceLanguage,
        targetLanguage,
        instructions: opts.instructions ?? null,
        originalText: post.originalCaption,
        translatedText: result.text,
        editedText: result.text,
        warning,
        provider: result.provider,
        model: result.model,
        durationMs: result.durationMs,
      },
    });
    // A new draft needs review, unless an approved caption already exists (keep it until the new one is approved)
    const captionStatus: CaptionStatus = previousStatus === 'APPROVED' ? 'APPROVED' : 'TRANSLATED';
    await prisma.contentPost.update({ where: { id: postId }, data: { captionStatus } });
    await logHistory({
      postId,
      entityType: 'translation',
      entityId: translation.id,
      action: 'caption_translated',
      message: `Caption translated to ${target === 'fi' ? 'Finnish' : target} (v${version}, ${result.provider}/${result.model})`,
      metadata: { notes: result.notes, durationMs: result.durationMs, warning },
      userId,
    });
    await recomputeStatus(postId, userId);
    return { ...translation, translatorNotes: result.notes };
  } catch (err) {
    const error = (err as Error).message;
    if (isConfigError(err)) {
      // Configuration problem, not a translation failure: restore the previous state
      await prisma.contentPost.update({ where: { id: postId }, data: { captionStatus: previousStatus } });
      await recomputeStatus(postId, userId);
      throw aiFailure(err);
    }
    await prisma.translation.create({
      data: {
        postId, kind: 'CAPTION', version, status: 'FAILED', sourceLanguage, targetLanguage, instructions: opts.instructions ?? null,
        originalText: post.originalCaption, provider: 'n/a', model: 'n/a', error,
      },
    });
    // Do not lose completed work: keep an approved / translated caption status
    const captionStatus: CaptionStatus = previousStatus === 'APPROVED' || previousStatus === 'TRANSLATED' ? previousStatus : 'FAILED';
    await prisma.contentPost.update({ where: { id: postId }, data: { captionStatus } });
    await logHistory({ postId, entityType: 'translation', action: 'caption_translation_failed', message: error, success: false, userId });
    await recomputeStatus(postId, userId, captionStatus === 'FAILED' ? error : undefined);
    throw aiFailure(err);
  }
}

// ─── Article ────────────────────────────────────────────────

export async function translateArticle(
  postId: string,
  opts: { mode: ArticleMode; instructions?: string | null; sourceLanguage?: string; engine?: AiEngine },
  userId?: string,
) {
  const post = await prisma.contentPost.findUnique({ where: { id: postId }, include: { article: true } });
  if (!post) throw notFound('Post');
  const article = post.article;
  if (!article || !article.originalContent?.trim()) {
    throw badRequest('Add the original article content (or a permitted excerpt) in the Article Manager before translating');
  }
  if (article.usagePermission === 'NOT_PERMITTED') {
    throw badRequest('Usage permission for this article is set to "Not permitted". Update the permission before translating.');
  }
  const mode: ArticleMode = article.usagePermission === 'SUMMARY_ONLY' && opts.mode === 'translate' ? 'summarize' : opts.mode;
  const sourceLanguage = opts.sourceLanguage ?? post.originalLanguage;
  const previousStatus = article.status;
  const version = await nextVersion(postId, 'ARTICLE');

  // Preserve the current working copy (it may contain manual edits) in the latest version before overwriting
  const latest = await prisma.translation.findFirst({
    where: { articleId: article.id, status: { not: 'FAILED' } },
    orderBy: { version: 'desc' },
  });
  if (latest && article.finnishContent) {
    await prisma.translation.update({
      where: { id: latest.id },
      data: { editedText: article.finnishContent, editedTitle: article.finnishTitle },
    });
  }

  await prisma.article.update({ where: { id: article.id }, data: { status: 'TRANSLATING' } });
  await recomputeStatus(postId, userId);

  try {
    const result = await generateJson({
      system: ARTICLE_SYSTEM,
      prompt: articlePrompt({
        title: article.originalTitle,
        content: article.originalContent,
        url: article.originalUrl,
        sourceLanguage,
        mode,
        instructions: opts.instructions,
      }),
      schema: ARTICLE_SCHEMA,
      schemaName: 'finnish_article',
      maxTokens: 32000,
    }, providerOf(opts.engine ?? 'ai'));
    const d = result.data;
    const warning = mode === 'translate' ? completenessWarning(article.originalContent, d.finnishContent) : null;
    const slug = slugify(d.slug || d.finnishTitle);
    const translation = await prisma.translation.create({
      data: {
        postId,
        articleId: article.id,
        kind: 'ARTICLE',
        version,
        status: 'DRAFT',
        mode,
        sourceLanguage,
        instructions: opts.instructions ?? null,
        originalTitle: article.originalTitle,
        originalText: article.originalContent,
        translatedTitle: d.finnishTitle,
        translatedText: d.finnishContent,
        editedTitle: d.finnishTitle,
        editedText: d.finnishContent,
        seoTitle: d.seoTitle,
        metaDescription: d.metaDescription,
        slug,
        warning,
        provider: result.provider,
        model: result.model,
        durationMs: result.durationMs,
      },
    });
    await prisma.article.update({
      where: { id: article.id },
      data: {
        finnishTitle: d.finnishTitle,
        finnishContent: d.finnishContent,
        seoTitle: d.seoTitle,
        metaDescription: d.metaDescription,
        slug,
        status: 'TRANSLATED',
        approvedAt: null,
      },
    });
    await logHistory({
      postId,
      entityType: 'translation',
      entityId: translation.id,
      action: 'article_translated',
      message: `Article ${mode === 'translate' ? 'translated' : mode === 'rewrite' ? 'rewritten' : 'summarised'} in Finnish (v${version}, ${result.provider}/${result.model})`,
      metadata: { mode, durationMs: result.durationMs, warning },
      userId,
    });
    await recomputeStatus(postId, userId);
    return translation;
  } catch (err) {
    const error = (err as Error).message;
    if (isConfigError(err)) {
      await prisma.article.update({ where: { id: article.id }, data: { status: previousStatus } });
      await recomputeStatus(postId, userId);
      throw aiFailure(err);
    }
    await prisma.translation.create({
      data: {
        postId, articleId: article.id, kind: 'ARTICLE', version, status: 'FAILED', mode, sourceLanguage,
        instructions: opts.instructions ?? null, originalTitle: article.originalTitle, originalText: article.originalContent,
        provider: 'n/a', model: 'n/a', error,
      },
    });
    const keep = previousStatus === 'APPROVED' || previousStatus === 'TRANSLATED';
    await prisma.article.update({ where: { id: article.id }, data: { status: keep ? previousStatus : 'FAILED' } });
    await logHistory({ postId, entityType: 'translation', action: 'article_translation_failed', message: error, success: false, userId });
    await recomputeStatus(postId, userId, keep ? undefined : error);
    throw aiFailure(err);
  }
}

// ─── Review actions ─────────────────────────────────────────

async function getTranslation(id: string) {
  const t = await prisma.translation.findUnique({ where: { id } });
  if (!t) throw notFound('Translation');
  return t;
}

async function isLatest(t: { id: string; postId: string; kind: TranslationKind }) {
  const latest = await prisma.translation.findFirst({
    where: { postId: t.postId, kind: t.kind, status: { not: 'FAILED' } },
    orderBy: { version: 'desc' },
    select: { id: true },
  });
  return latest?.id === t.id;
}

export async function updateTranslation(
  id: string,
  input: { editedText?: string; editedTitle?: string | null; seoTitle?: string | null; metaDescription?: string | null; slug?: string | null },
  userId?: string,
) {
  const t = await getTranslation(id);
  if (t.status === 'FAILED') throw badRequest('A failed translation cannot be edited - run the translation again');
  const data: Prisma.TranslationUpdateInput = { ...input };
  if (input.slug) data.slug = slugify(input.slug);
  const updated = await prisma.translation.update({ where: { id }, data });

  // Keep the article working copy in sync when editing the current article translation
  if (t.kind === 'ARTICLE' && t.articleId && (await isLatest(t))) {
    await prisma.article.update({
      where: { id: t.articleId },
      data: {
        finnishContent: updated.editedText ?? undefined,
        finnishTitle: updated.editedTitle ?? undefined,
        seoTitle: updated.seoTitle,
        metaDescription: updated.metaDescription,
        slug: updated.slug,
      },
    });
  }
  // Editing an approved caption updates the final caption directly
  if (t.kind === 'CAPTION' && t.status === 'APPROVED' && input.editedText !== undefined) {
    await prisma.contentPost.update({ where: { id: t.postId }, data: { finalCaption: input.editedText } });
  }
  await logHistory({ postId: t.postId, entityType: 'translation', entityId: id, action: 'translation_edited', message: `${t.kind.toLowerCase()} translation v${t.version} edited`, userId });
  return updated;
}

export async function approveTranslation(id: string, userId?: string) {
  const t = await getTranslation(id);
  if (t.status === 'FAILED') throw badRequest('A failed translation cannot be approved');
  const text = (t.editedText ?? t.translatedText ?? '').trim();
  if (!text) throw badRequest('The translation is empty');
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    // Only one approved version per post + kind
    await tx.translation.updateMany({ where: { postId: t.postId, kind: t.kind, status: 'APPROVED', NOT: { id } }, data: { status: 'DRAFT' } });
    await tx.translation.update({ where: { id }, data: { status: 'APPROVED', reviewedAt: now } });
    if (t.kind === 'CAPTION') {
      await tx.contentPost.update({ where: { id: t.postId }, data: { finalCaption: text, captionStatus: 'APPROVED', captionApprovedAt: now } });
    } else if (t.articleId) {
      await tx.article.update({
        where: { id: t.articleId },
        data: {
          finnishTitle: t.editedTitle ?? t.translatedTitle,
          finnishContent: text,
          seoTitle: t.seoTitle,
          metaDescription: t.metaDescription,
          slug: t.slug,
          status: 'APPROVED',
          approvedAt: now,
        },
      });
    }
  });
  await logHistory({ postId: t.postId, entityType: 'translation', entityId: id, action: `${t.kind.toLowerCase()}_approved`, message: `${t.kind === 'CAPTION' ? 'Caption' : 'Article'} translation v${t.version} approved`, userId });
  await recomputeStatus(t.postId, userId);
  return getTranslation(id);
}

export async function rejectTranslation(id: string, userId?: string) {
  const t = await getTranslation(id);
  if (t.status === 'FAILED') throw badRequest('A failed translation cannot be rejected');
  await prisma.translation.update({ where: { id }, data: { status: 'REJECTED', reviewedAt: new Date() } });

  if (t.kind === 'CAPTION') {
    const post = await prisma.contentPost.findUniqueOrThrow({ where: { id: t.postId } });
    const stillApproved = await prisma.translation.count({ where: { postId: t.postId, kind: 'CAPTION', status: 'APPROVED' } });
    if (!stillApproved) {
      await prisma.contentPost.update({
        where: { id: t.postId },
        data: { captionStatus: 'NONE', finalCaption: post.captionStatus === 'APPROVED' ? null : post.finalCaption, captionApprovedAt: null },
      });
    }
  } else if (t.articleId) {
    const stillApproved = await prisma.translation.count({ where: { articleId: t.articleId, status: 'APPROVED' } });
    if (!stillApproved) await prisma.article.update({ where: { id: t.articleId }, data: { status: 'REJECTED', approvedAt: null } });
  }
  await logHistory({ postId: t.postId, entityType: 'translation', entityId: id, action: `${t.kind.toLowerCase()}_rejected`, message: `${t.kind === 'CAPTION' ? 'Caption' : 'Article'} translation v${t.version} rejected`, userId });
  await recomputeStatus(t.postId, userId);
  return getTranslation(id);
}

export async function listTranslations(filter: { postId?: string; kind?: TranslationKind }) {
  return prisma.translation.findMany({
    where: { postId: filter.postId, kind: filter.kind },
    orderBy: [{ createdAt: 'desc' }],
    take: 200,
  });
}

/** Posts that need translation work, for the Translation Manager. */
export async function translationQueue(q: { search?: string; filter: string; skip: number; take: number }) {
  const filters: Record<string, Prisma.ContentPostWhereInput> = {
    all: {},
    caption_pending: { captionStatus: { in: ['NONE', 'PENDING'] } },
    caption_review: { captionStatus: 'TRANSLATED' },
    article_pending: { article: { status: { in: ['DRAFT', 'TRANSLATING', 'REJECTED'] } } },
    article_review: { article: { status: 'TRANSLATED' } },
    failed: { OR: [{ captionStatus: 'FAILED' }, { article: { status: 'FAILED' } }] },
    approved: { captionStatus: 'APPROVED', OR: [{ article: null }, { article: { status: 'APPROVED' } }] },
  };
  const where: Prisma.ContentPostWhereInput = {
    AND: [
      filters[q.filter] ?? {},
      q.search
        ? {
            OR: [
              { originalCaption: { contains: q.search, mode: 'insensitive' } },
              { finalCaption: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {},
    ],
  };
  const [items, total] = await Promise.all([
    prisma.contentPost.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      skip: q.skip,
      take: q.take,
      select: {
        id: true,
        originalCaption: true,
        originalLanguage: true,
        finalCaption: true,
        captionStatus: true,
        status: true,
        updatedAt: true,
        source: { select: { name: true } },
        article: { select: { id: true, status: true, originalTitle: true, finnishTitle: true, originalContent: true } },
        _count: { select: { translations: true } },
      },
    }),
    prisma.contentPost.count({ where }),
  ]);
  return {
    items: items.map(({ article, ...p }) => ({
      ...p,
      article: article
        ? { id: article.id, status: article.status, originalTitle: article.originalTitle, finnishTitle: article.finnishTitle, hasContent: Boolean(article.originalContent?.trim()) }
        : null,
    })),
    total,
  };
}


/** Stores a caption written by the editor (no AI call). Recorded honestly with provider "manual". */
export async function manualCaption(postId: string, text: string, userId?: string) {
  const post = await prisma.contentPost.findUnique({ where: { id: postId } });
  if (!post) throw notFound('Post');
  const version = await nextVersion(postId, 'CAPTION');
  const translation = await prisma.translation.create({
    data: {
      postId,
      kind: 'CAPTION',
      version,
      status: 'DRAFT',
      mode: 'manual',
      sourceLanguage: post.originalLanguage,
      originalText: post.originalCaption,
      translatedText: text,
      editedText: text,
      provider: 'manual',
      model: 'editor',
    },
  });
  if (post.captionStatus !== 'APPROVED') await prisma.contentPost.update({ where: { id: postId }, data: { captionStatus: 'TRANSLATED' } });
  await logHistory({ postId, entityType: 'translation', entityId: translation.id, action: 'caption_written_manually', message: `Finnish caption written manually (v${version})`, userId });
  await recomputeStatus(postId, userId);
  return translation;
}
