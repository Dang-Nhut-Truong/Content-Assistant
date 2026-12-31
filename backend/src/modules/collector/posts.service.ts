import type { Prisma, WorkflowStatus } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { absolutePath, deleteStoredFile, persistUpload, publicMediaUrl } from '../../lib/storage.js';
import { badRequest, conflict, notFound } from '../../utils/http-error.js';
import { isFacebookUrl, normalizeUrl } from '../../utils/url.js';
import { logHistory, recomputeStatus } from '../workflow/workflow.service.js';
import { integrations, type UrlPreview } from './integrations/index.js';
import type { postFieldsSchema, updatePostSchema } from './posts.schema.js';
import { captionHash, imageHash } from '../../lib/dedupe.js';
import { STOPPED_MESSAGE, stopPost } from '../../lib/post-queue.js';
import { refresh } from '../../lib/realtime.js';
import { countryOf, imagePromptFor } from '../settings/image-prompt.js';
import { postLanguages } from './post-language.js';
import sharp from 'sharp';
import { readFile, writeFile } from 'node:fs/promises';

type CreateInput = z.infer<typeof postFieldsSchema>;
type UpdateInput = z.infer<typeof updatePostSchema>;

export const withImageUrl = <T extends { storagePath: string }>(img: T) => ({ ...img, url: publicMediaUrl(img.storagePath) });
export const withVideoUrl = <T extends { storagePath: string | null }>(v: T) => ({ ...v, url: publicMediaUrl(v.storagePath) });

async function assertUniquePostUrl(postUrl: string | null | undefined, exceptId?: string) {
  if (!postUrl) return;
  const existing = await prisma.contentPost.findFirst({ where: { postUrl }, select: { id: true } });
  if (existing && existing.id !== exceptId) throw conflict('This Facebook post has already been collected', { postId: existing.id });
}

async function assertSource(sourceId: string | null | undefined) {
  if (!sourceId) return;
  const source = await prisma.source.findUnique({ where: { id: sourceId }, select: { id: true } });
  if (!source) throw badRequest('Selected source does not exist');
}

export async function listPosts(q: {
  search?: string;
  status?: string;
  sourceId?: string;
  media?: 'video' | 'novideo' | 'ai' | 'original';
  from?: Date;
  to?: Date;
  ids?: string[];
  skip: number;
  take: number;
}) {
  const statuses = q.status ? (q.status.split(',') as WorkflowStatus[]) : undefined;
  const where: Prisma.ContentPostWhereInput = {
    status: statuses ? { in: statuses } : undefined,
    sourceId: q.sourceId,
    id: q.ids ? { in: q.ids } : undefined,
    collectedAt: q.from || q.to ? { gte: q.from, lte: q.to } : undefined,
    ...(q.media === 'video' ? { videos: { some: { status: 'READY' } } } : {}),
    ...(q.media === 'novideo' ? { videos: { none: { status: 'READY' } } } : {}),
    ...(q.media === 'ai' ? { images: { some: { remadeAt: { not: null } } } } : {}),
    ...(q.media === 'original' ? { images: { none: { remadeAt: { not: null } } } } : {}),
    ...(q.search
      ? {
          OR: [
            { originalCaption: { contains: q.search, mode: 'insensitive' } },
            { finalCaption: { contains: q.search, mode: 'insensitive' } },
            { notes: { contains: q.search, mode: 'insensitive' } },
            { postUrl: { contains: q.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.contentPost.findMany({
      where,
      orderBy: { collectedAt: 'desc' },
      skip: q.skip,
      take: q.take,
      omit: { wpContent: true },
      include: {
        source: { select: { id: true, name: true } },
        images: { orderBy: { position: 'asc' }, take: 1 },
        article: { select: { id: true, status: true, finnishTitle: true } },
        package: { select: { id: true, status: true } },
        _count: { select: { images: true, videos: { where: { status: 'READY' } } } },
        // newest usable caption translation, for titles in lists
        translations: {
          where: { kind: 'CAPTION', status: { notIn: ['FAILED', 'REJECTED'] } },
          orderBy: { version: 'desc' },
          take: 1,
          select: { editedText: true, translatedText: true, targetLanguage: true },
        },
      },
    }),
    prisma.contentPost.count({ where }),
  ]);
  return {
    items: items.map(({ images, _count, translations, ...p }) => ({
      ...p,
      translatedCaption: translations[0] ? (translations[0].editedText ?? translations[0].translatedText) : null,
      translatedLanguage: translations[0]?.targetLanguage ?? null,
      thumbnail: images[0] ? publicMediaUrl(images[0].storagePath) : null,
      imageCount: _count.images,
      videoCount: _count.videos,
    })),
    total,
  };
}

export async function getPost(id: string) {
  const post = await prisma.contentPost.findUnique({
    where: { id },
    include: {
      source: true,
      images: { orderBy: { position: 'asc' } },
      videos: { orderBy: { createdAt: 'desc' }, include: { template: { select: { id: true, name: true } } } },
      translations: { orderBy: [{ kind: 'asc' }, { version: 'desc' }] },
      article: { include: { featuredImage: true } },
      package: true,
      history: { orderBy: { createdAt: 'desc' }, take: 50, include: { user: { select: { name: true } } } },
    },
  });
  if (!post) throw notFound('Post');
  const { wpContent, ...rest } = post;
  // Translation settings chosen for the automatic run that collected this post (if any)
  const job = await prisma.collectJob.findFirst({
    where: { postIds: { has: id } },
    orderBy: { createdAt: 'desc' },
    select: { targetLanguage: true, translator: true, language: true },
  });
  return {
    ...rest,
    /** A translation is saved: Republish works without translating again. */
    wpSaved: Boolean(post.wpTitle && wpContent),
    collectSettings: job,
    images: post.images.map(withImageUrl),
    videos: post.videos.map(withVideoUrl),
    article: post.article
      ? { ...post.article, featuredImage: post.article.featuredImage ? withImageUrl(post.article.featuredImage) : null }
      : null,
  };
}

async function syncArticleUrl(postId: string, articleUrl: string | null | undefined) {
  if (articleUrl === undefined) return;
  const article = await prisma.article.findUnique({ where: { postId } });
  if (articleUrl) {
    if (article) await prisma.article.update({ where: { postId }, data: { originalUrl: articleUrl } });
    else await prisma.article.create({ data: { postId, originalUrl: articleUrl } });
  } else if (article && !article.originalContent && !article.finnishContent) {
    // Remove an empty draft when the related article URL is cleared
    await prisma.article.delete({ where: { postId } });
  }
}

export async function createPost(input: CreateInput, files: Express.Multer.File[], userId?: string) {
  const postUrl = input.postUrl ? normalizeUrl(input.postUrl) : null;
  await assertUniquePostUrl(postUrl);
  await assertSource(input.sourceId);

  // Validate + store images first so a bad file rejects the whole request
  const stored = [];
  try {
    for (const file of files) stored.push(await persistUpload(file, 'images'));
  } catch (err) {
    await Promise.all(stored.map((s) => deleteStoredFile(s.storagePath)));
    await Promise.all(files.map((f) => deleteStoredFile(f.path).catch(() => undefined)));
    throw err;
  }

  try {
    const post = await prisma.contentPost.create({
      data: {
        sourceId: input.sourceId ?? null,
        postUrl,
        originalCaption: input.originalCaption,
        originalLanguage: input.originalLanguage,
        articleUrl: input.articleUrl ?? null,
        collectedAt: input.collectedAt ?? new Date(),
        notes: input.notes ?? null,
        collectionMethod: input.collectionMethod,
        status: 'COLLECTED',
        createdById: userId ?? null,
        captionHash: captionHash(input.originalCaption),
        images: { create: await Promise.all(stored.map(async (s, position) => ({ ...s, position, dhash: await imageHash(absolutePath(s.storagePath)) }))) },
      },
    });
    await syncArticleUrl(post.id, input.articleUrl);
    await logHistory({
      postId: post.id,
      entityType: 'post',
      entityId: post.id,
      action: 'post_collected',
      message: `Post collected with ${stored.length} image(s)`,
      toStatus: 'COLLECTED',
      userId,
    });
    await recomputeStatus(post.id, userId);
    return getPost(post.id);
  } catch (err) {
    await Promise.all(stored.map((s) => deleteStoredFile(s.storagePath)));
    throw err;
  }
}

export async function updatePost(id: string, input: UpdateInput, userId?: string) {
  const existing = await prisma.contentPost.findUnique({ where: { id } });
  if (!existing) throw notFound('Post');
  const data: Prisma.ContentPostUncheckedUpdateInput = {};
  if (input.postUrl !== undefined) {
    data.postUrl = input.postUrl ? normalizeUrl(input.postUrl) : null;
    await assertUniquePostUrl(data.postUrl as string | null, id);
  }
  if (input.sourceId !== undefined) {
    await assertSource(input.sourceId);
    data.sourceId = input.sourceId;
  }
  if (input.originalCaption !== undefined) {
    data.originalCaption = input.originalCaption;
    data.captionHash = captionHash(input.originalCaption);
  }
  if (input.originalLanguage !== undefined) data.originalLanguage = input.originalLanguage;
  if (input.articleUrl !== undefined) data.articleUrl = input.articleUrl;
  if (input.collectedAt) data.collectedAt = input.collectedAt;
  if (input.notes !== undefined) data.notes = input.notes;

  await prisma.contentPost.update({ where: { id }, data });
  await syncArticleUrl(id, input.articleUrl);
  await logHistory({ postId: id, entityType: 'post', entityId: id, action: 'post_updated', message: 'Post details updated', userId });
  await recomputeStatus(id, userId);
  return getPost(id);
}

export async function deletePost(id: string, userId?: string) {
  const post = await prisma.contentPost.findUnique({
    where: { id },
    include: { images: { select: { storagePath: true } }, videos: { select: { storagePath: true } } },
  });
  if (!post) throw notFound('Post');
  stopPost(id); // nothing keeps translating or publishing a deleted post
  await prisma.contentPost.delete({ where: { id } });
  await Promise.all([...post.images, ...post.videos].map((m) => deleteStoredFile(m.storagePath)));
  await logHistory({ entityType: 'post', entityId: id, action: 'post_deleted', message: 'Post and its media deleted', userId });
}

/** Deletes several posts (with their media). Returns how many were deleted. */
export async function deletePosts(ids: string[], userId?: string) {
  let deleted = 0;
  for (const id of new Set(ids)) {
    try {
      await deletePost(id, userId);
      deleted++;
    } catch (err) {
      if (!(err instanceof Error && /not found/i.test(err.message))) throw err;
    }
  }
  return { deleted };
}

/**
 * Stops the background work on posts: caption translation and WordPress publishing that are
 * waiting in line or running. A stopped article is never published; Retry starts it again.
 */
export async function stopPosts(ids: string[] | 'all', userId?: string) {
  const running = await prisma.contentPost.findMany({
    where: {
      ...(ids === 'all' ? {} : { id: { in: ids } }),
      OR: [{ captionStatus: 'PENDING' }, { wpStatus: { in: ['QUEUED', 'PENDING'] } }],
    },
    select: { id: true, captionStatus: true, wpStatus: true },
  });
  for (const p of running) {
    stopPost(p.id);
    await prisma.contentPost.update({
      where: { id: p.id },
      data: {
        ...(p.captionStatus === 'PENDING' ? { captionStatus: 'NONE' } : {}),
        ...(p.wpStatus === 'QUEUED' || p.wpStatus === 'PENDING' ? { wpStatus: 'FAILED', wpError: STOPPED_MESSAGE } : {}),
      },
    });
    await logHistory({ postId: p.id, entityType: 'post', action: 'work_stopped', message: 'Translation / publishing stopped by the user', userId });
  }
  return { stopped: running.length };
}

export async function addImages(postId: string, files: Express.Multer.File[], userId?: string) {
  const post = await prisma.contentPost.findUnique({ where: { id: postId }, include: { _count: { select: { images: true } } } });
  if (!post) {
    await Promise.all(files.map((f) => deleteStoredFile(f.path).catch(() => undefined)));
    throw notFound('Post');
  }
  if (files.length === 0) throw badRequest('No image files received');
  let position = post._count.images;
  const created = [];
  for (const file of files) {
    const stored = await persistUpload(file, 'images');
    const dhash = await imageHash(absolutePath(stored.storagePath));
    created.push(await prisma.contentImage.create({ data: { ...stored, dhash, postId, position: position++ } }));
  }
  await logHistory({ postId, entityType: 'image', action: 'images_added', message: `${created.length} image(s) added`, userId });
  return created.map(withImageUrl);
}

export async function deleteImage(postId: string, imageId: string, userId?: string) {
  const image = await prisma.contentImage.findFirst({ where: { id: imageId, postId } });
  if (!image) throw notFound('Image');
  await prisma.contentImage.delete({ where: { id: imageId } });
  await deleteStoredFile(image.storagePath);
  await logHistory({ postId, entityType: 'image', entityId: imageId, action: 'image_deleted', message: `Image "${image.originalName}" deleted`, userId });
}

/** The language the post is translated to (see postLanguages). */
async function postLanguage(postId: string) {
  return (await postLanguages([postId])).get(postId) ?? 'fi';
}

/** The prompt to remake an image by hand (Gemini / Flow): people, setting and flag of the post's language. */
export async function remakePrompt(postId: string, language?: string) {
  if (!(await prisma.contentPost.findUnique({ where: { id: postId }, select: { id: true } }))) throw notFound('Post');
  const lang = language || (await postLanguage(postId));
  return { language: lang, country: countryOf(lang), prompt: imagePromptFor(lang) };
}

/**
 * Remade images come as WebP (Flow, Gemini), which Facebook's bulk tool and many apps refuse:
 * the upload is re-encoded in place as a JPEG (quality 92, white background).
 */
async function webpToJpeg(file: Express.Multer.File) {
  const input = await readFile(file.path);
  const meta = await sharp(input).metadata().catch(() => null);
  if (meta?.format !== 'webp') return;
  const jpeg = await sharp(input).flatten({ background: '#ffffff' }).jpeg({ quality: 92, mozjpeg: true }).toBuffer();
  await writeFile(file.path, jpeg);
  file.mimetype = 'image/jpeg';
  file.size = jpeg.length;
  file.originalname = file.originalname.replace(/\.webp$/i, '') + '.jpg';
}

/**
 * Replaces an image's file with a remade one (e.g. made on Gemini by hand). The image keeps its place
 * and its original dhash, so the same picture collected again is still recognised.
 */
export async function replaceImage(postId: string, imageId: string, file: Express.Multer.File | undefined, userId?: string) {
  const image = await prisma.contentImage.findFirst({ where: { id: imageId, postId } });
  if (!image) {
    if (file) await deleteStoredFile(file.path).catch(() => undefined);
    throw notFound('Image');
  }
  if (!file) throw badRequest('No image file received');
  await webpToJpeg(file);
  const stored = await persistUpload(file, 'images');
  const updated = await prisma.contentImage.update({ where: { id: imageId }, data: { storagePath: stored.storagePath, mimeType: stored.mimeType, size: stored.size, originalName: stored.originalName, remadeAt: new Date(), geminiQueued: false } });
  await deleteStoredFile(image.storagePath);
  await logHistory({ postId, entityType: 'image', entityId: imageId, action: 'image_replaced', message: 'Image replaced by a remade one', userId });
  refresh('posts', 'gemini-queue');
  return { ...updated, url: publicMediaUrl(updated.storagePath) };
}

export async function reorderImages(postId: string, imageIds: string[]) {
  const images = await prisma.contentImage.findMany({ where: { postId }, select: { id: true } });
  const known = new Set(images.map((i) => i.id));
  if (imageIds.some((id) => !known.has(id))) throw badRequest('Unknown image id in order list');
  await prisma.$transaction(imageIds.map((id, position) => prisma.contentImage.update({ where: { id }, data: { position } })));
}

function detectKind(url: URL): UrlPreview['kind'] {
  const p = url.pathname.toLowerCase();
  if (p.includes('/reel/')) return 'reel';
  if (p.includes('/videos/') || url.hostname === 'fb.watch' || p.startsWith('/watch')) return 'video';
  if (p.includes('/photo') || p.includes('/photos/')) return 'photo';
  if (p.includes('/posts/') || p.includes('/permalink') || p.includes('story.php') || url.searchParams.has('story_fbid') || p.includes('/share/p/'))
    return 'post';
  if (p.split('/').filter(Boolean).length === 1) return 'page';
  return 'unknown';
}

/** Validates a URL, detects duplicates and matching source, and asks enabled integrations for extra data. */
export async function previewUrl(url: string): Promise<UrlPreview> {
  const normalizedUrl = normalizeUrl(url);
  const parsed = new URL(normalizedUrl);
  const facebook = isFacebookUrl(normalizedUrl);

  const duplicate = await prisma.contentPost.findFirst({ where: { postUrl: normalizedUrl }, select: { id: true, originalCaption: true } });

  let matchedSource: UrlPreview['matchedSource'] = null;
  if (facebook) {
    const pageSlug = parsed.pathname.split('/').filter(Boolean)[0]?.toLowerCase();
    if (pageSlug) {
      const sources = await prisma.source.findMany({ select: { id: true, name: true, url: true } });
      const hit = sources.find((s) => new URL(s.url).pathname.split('/').filter(Boolean)[0]?.toLowerCase() === pageSlug);
      if (hit) matchedSource = { id: hit.id, name: hit.name };
    }
  }

  const preview: UrlPreview = {
    url,
    normalizedUrl,
    kind: facebook ? detectKind(parsed) : 'unknown',
    isFacebook: facebook,
    duplicateOf: duplicate ? { id: duplicate.id, caption: duplicate.originalCaption.slice(0, 140) } : null,
    matchedSource,
    embedHtml: null,
    authorName: null,
    integrationsUsed: ['manual'],
  };

  if (facebook) {
    for (const integration of integrations) {
      if (!integration.preview || !integration.isAvailable()) continue;
      try {
        Object.assign(preview, await integration.preview(normalizedUrl));
        preview.integrationsUsed.push(integration.id);
      } catch (err) {
        console.warn(`[collector] ${integration.id} preview failed:`, (err as Error).message);
      }
    }
  }
  return preview;
}
