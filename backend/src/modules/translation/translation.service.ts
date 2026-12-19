import type { CaptionStatus, Prisma, TranslationKind } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { badRequest, notFound } from '../../utils/http-error.js';
import { slugify } from '../../utils/url.js';
import { logHistory, recomputeStatus } from '../workflow/workflow.service.js';

/**
 * Translations are made by Chrome's built-in translator, in the app page or in the extension
 * (free, on the user's computer). The server stores them as versions to review and approve.
 */
const PROVIDER = 'chrome';
const MODEL = 'built-in translator';

async function nextVersion(postId: string, kind: TranslationKind) {
  const last = await prisma.translation.findFirst({ where: { postId, kind }, orderBy: { version: 'desc' }, select: { version: true } });
  return (last?.version ?? 0) + 1;
}

const paragraphs = (t: string) => t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).length;

/**
 * Flags a result that is much shorter than the original or has lost paragraphs, so the editor
 * checks it before approving.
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

export type CaptionEngine = 'browser';

/** Saves a caption translated by Chrome's translator as a new draft version. */
export async function translateCaption(
  postId: string,
  opts: { sourceLanguage?: string; targetLanguage?: string; engine?: CaptionEngine; text: string },
  userId?: string,
) {
  const text = opts.text?.trim();
  if (!text) throw badRequest('The translation is empty');
  const target = opts.targetLanguage ?? 'fi';
  const targetLanguage = target === 'fi' ? 'fi-FI' : target;
  const post = await prisma.contentPost.findUnique({ where: { id: postId } });
  if (!post) throw notFound('Post');
  const sourceLanguage = opts.sourceLanguage ?? post.originalLanguage;
  const previousStatus: CaptionStatus = post.captionStatus === 'PENDING' ? 'NONE' : post.captionStatus;
  const version = await nextVersion(postId, 'CAPTION');
  const warning = completenessWarning(post.originalCaption, text);
  const translation = await prisma.translation.create({
    data: {
      postId,
      kind: 'CAPTION',
      version,
      status: 'DRAFT',
      sourceLanguage,
      targetLanguage,
      originalText: post.originalCaption,
      translatedText: text,
      editedText: text,
      warning,
      provider: PROVIDER,
      model: MODEL,
      durationMs: 0,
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
    message: `Caption translated to ${target === 'fi' ? 'Finnish' : target} with Chrome's translator (v${version})`,
    metadata: { warning },
    userId,
  });
  await recomputeStatus(postId, userId);
  return translation;
}

// ─── Article ────────────────────────────────────────────────

/** Saves an article translated by Chrome's translator in the Article Manager as a new draft version. */
export async function translateArticle(
  postId: string,
  input: { sourceLanguage?: string; title: string; content: string },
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
  if (article.usagePermission === 'SUMMARY_ONLY') {
    throw badRequest('This article may only be summarised, and Chrome\'s translator can only translate: write the Finnish summary yourself in the Article Manager.');
  }
  const sourceLanguage = input.sourceLanguage ?? post.originalLanguage;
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

  const title = input.title.trim();
  const content = input.content.trim();
  const firstParagraph = content.split(/\n\s*\n/)[0] ?? '';
  const metaDescription = firstParagraph.length > 155 ? `${firstParagraph.slice(0, 152).trimEnd()}…` : firstParagraph;
  const seoTitle = title.length > 60 ? `${title.slice(0, 57).trimEnd()}…` : title;
  const slug = slugify(title);
  const warning = completenessWarning(article.originalContent, content);
  const translation = await prisma.translation.create({
    data: {
      postId,
      articleId: article.id,
      kind: 'ARTICLE',
      version,
      status: 'DRAFT',
      mode: 'translate',
      sourceLanguage,
      originalTitle: article.originalTitle,
      originalText: article.originalContent,
      translatedTitle: title,
      translatedText: content,
      editedTitle: title,
      editedText: content,
      seoTitle,
      metaDescription,
      slug,
      warning,
      provider: PROVIDER,
      model: MODEL,
      durationMs: 0,
    },
  });
  await prisma.article.update({
    where: { id: article.id },
    data: { finnishTitle: title, finnishContent: content, seoTitle, metaDescription, slug, status: 'TRANSLATED', approvedAt: null },
  });
  await logHistory({
    postId,
    entityType: 'translation',
    entityId: translation.id,
    action: 'article_translated',
    message: `Article translated in Finnish with Chrome's translator (v${version})`,
    metadata: { warning },
    userId,
  });
  await recomputeStatus(postId, userId);
  return translation;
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
