import type { CaptionStatus, Prisma, TranslationKind } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { badRequest, HttpError, notFound } from '../../utils/http-error.js';
import { slugify } from '../../utils/url.js';
import { generateJson } from '../ai/ai.service.js';
import { AiError } from '../ai/ai.types.js';
import { logHistory, recomputeStatus } from '../workflow/workflow.service.js';
import {
  ARTICLE_SCHEMA,
  ARTICLE_SYSTEM,
  articlePrompt,
  CAPTION_SCHEMA,
  CAPTION_SYSTEM,
  captionPrompt,
  type ArticleMode,
} from './translation.prompts.js';

async function nextVersion(postId: string, kind: TranslationKind) {
  const last = await prisma.translation.findFirst({ where: { postId, kind }, orderBy: { version: 'desc' }, select: { version: true } });
  return (last?.version ?? 0) + 1;
}

function aiFailure(err: unknown): HttpError {
  if (err instanceof AiError) {
    const status = err.kind === 'not_configured' ? 503 : err.kind === 'timeout' ? 504 : 502;
    return new HttpError(status, err.message, { kind: err.kind }, `AI_${err.kind.toUpperCase()}`);
  }
  return new HttpError(502, `Translation failed: ${(err as Error).message}`, undefined, 'AI_PROVIDER_ERROR');
}

const isConfigError = (err: unknown) => err instanceof AiError && err.kind === 'not_configured';

// ─── Caption ────────────────────────────────────────────────

export async function translateCaption(postId: string, opts: { instructions?: string | null; sourceLanguage?: string }, userId?: string) {
  const post = await prisma.contentPost.findUnique({ where: { id: postId } });
  if (!post) throw notFound('Post');
  const sourceLanguage = opts.sourceLanguage ?? post.originalLanguage;
  const previousStatus = post.captionStatus;
  const version = await nextVersion(postId, 'CAPTION');

  await prisma.contentPost.update({ where: { id: postId }, data: { captionStatus: 'PENDING' } });
  await recomputeStatus(postId, userId);

  try {
    const result = await generateJson({
      system: CAPTION_SYSTEM,
      prompt: captionPrompt(post.originalCaption, sourceLanguage, opts.instructions),
      schema: CAPTION_SCHEMA,
      schemaName: 'finnish_caption',
      maxTokens: 8000,
    });
    const translation = await prisma.translation.create({
      data: {
        postId,
        kind: 'CAPTION',
        version,
        status: 'DRAFT',
        sourceLanguage,
        instructions: opts.instructions ?? null,
        originalText: post.originalCaption,
        translatedText: result.data.translation,
        editedText: result.data.translation,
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
      message: `Caption translated to Finnish (v${version}, ${result.provider}/${result.model})`,
      metadata: { notes: result.data.translatorNotes, durationMs: result.durationMs },
      userId,
    });
    await recomputeStatus(postId, userId);
    return { ...translation, translatorNotes: result.data.translatorNotes };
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
        postId, kind: 'CAPTION', version, status: 'FAILED', sourceLanguage, instructions: opts.instructions ?? null,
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
  opts: { mode: ArticleMode; instructions?: string | null; sourceLanguage?: string },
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
    });
    const d = result.data;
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
      metadata: { mode, durationMs: result.durationMs },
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
