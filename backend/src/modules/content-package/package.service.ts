import { ZipArchive } from 'archiver';
import { createReadStream, existsSync } from 'node:fs';
import type { Response } from 'express';
import type { PackageStatus, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { absolutePath, publicMediaUrl } from '../../lib/storage.js';
import { badRequest, notFound } from '../../utils/http-error.js';
import { htmlToText } from '../../utils/text.js';
import { withImageUrl, withVideoUrl } from '../collector/posts.service.js';
import { logHistory, recomputeStatus } from '../workflow/workflow.service.js';

export interface ReadinessItem {
  key: 'caption' | 'video' | 'article';
  label: string;
  ok: boolean;
  detail: string;
}

async function loadPostForPackage(postId: string) {
  const post = await prisma.contentPost.findUnique({
    where: { id: postId },
    include: {
      article: true,
      videos: { where: { status: 'READY' }, orderBy: [{ isSelected: 'desc' }, { completedAt: 'desc' }] },
      package: true,
    },
  });
  if (!post) throw notFound('Post');
  return post;
}

export async function readiness(postId: string) {
  const post = await loadPostForPackage(postId);
  const video = post.videos[0] ?? null;
  const items: ReadinessItem[] = [
    {
      key: 'caption',
      label: 'Approved Finnish caption',
      ok: post.captionStatus === 'APPROVED' && Boolean(post.finalCaption?.trim()),
      detail: post.captionStatus === 'APPROVED' ? 'Approved' : `Caption status: ${post.captionStatus}`,
    },
    {
      key: 'video',
      label: 'Generated video (MP4)',
      ok: Boolean(video),
      detail: video ? `${video.originalName ?? 'video'} selected` : 'No ready video uploaded yet',
    },
    {
      key: 'article',
      label: 'Approved Finnish article',
      ok: !post.article || post.article.status === 'APPROVED',
      detail: post.article ? `Article status: ${post.article.status}` : 'No related article (optional)',
    },
  ];
  return { postId, ready: items.every((i) => i.ok), items, packageId: post.package?.id ?? null };
}

/** Creates or refreshes the package snapshot. Requires all readiness checks to pass. */
export async function buildPackage(postId: string, userId?: string) {
  const check = await readiness(postId);
  if (!check.ready) {
    throw badRequest(`Package is not ready: ${check.items.filter((i) => !i.ok).map((i) => i.label).join(', ')}`, check.items);
  }
  const post = await loadPostForPackage(postId);
  const video = post.videos[0];
  if (!video.isSelected) await prisma.generatedVideo.update({ where: { id: video.id }, data: { isSelected: true } });

  const data = {
    videoId: video.id,
    captionFi: post.finalCaption,
    articleTitleFi: post.article?.finnishTitle ?? null,
    articleContentFi: post.article?.finnishContent ?? null,
    facebookPostUrl: post.postUrl,
    articleUrl: post.article?.originalUrl ?? post.articleUrl,
    translationStatus: post.captionStatus,
    videoStatus: video.status,
    articleStatus: post.article?.status ?? 'NONE',
  };
  const existing = post.package;
  const pkg = existing
    ? await prisma.contentPackage.update({
        where: { id: existing.id },
        data: { ...data, status: existing.status === 'COMPLETED' ? 'COMPLETED' : 'READY' },
      })
    : await prisma.contentPackage.create({ data: { ...data, postId, status: 'READY' } });

  await logHistory({
    postId,
    entityType: 'package',
    entityId: pkg.id,
    action: existing ? 'package_refreshed' : 'package_created',
    message: existing ? 'Content package refreshed with the latest approved content' : 'Content package created',
    userId,
  });
  await recomputeStatus(postId, userId);
  return getPackage(pkg.id);
}

export async function getPackage(id: string) {
  const pkg = await prisma.contentPackage.findUnique({
    where: { id },
    include: {
      video: true,
      post: {
        select: {
          id: true,
          originalCaption: true,
          originalLanguage: true,
          status: true,
          collectedAt: true,
          notes: true,
          source: { select: { id: true, name: true, url: true } },
          images: { orderBy: { position: 'asc' } },
          article: { select: { id: true, seoTitle: true, metaDescription: true, slug: true, categories: true, tags: true, attribution: true, sourceName: true, updatedAt: true, featuredImage: true } },
          finalCaption: true,
          updatedAt: true,
        },
      },
    },
  });
  if (!pkg) throw notFound('Content package');
  const featured = pkg.post.article?.featuredImage;
  // Detect if the approved sources changed after the snapshot
  const outdated =
    pkg.captionFi !== pkg.post.finalCaption || (pkg.post.article ? pkg.post.article.updatedAt > pkg.updatedAt : false);
  return {
    ...pkg,
    outdated,
    video: pkg.video ? withVideoUrl(pkg.video) : null,
    post: {
      ...pkg.post,
      images: pkg.post.images.map(withImageUrl),
      article: pkg.post.article ? { ...pkg.post.article, featuredImage: featured ? withImageUrl(featured) : null } : null,
    },
  };
}

export async function listPackages(q: { status?: PackageStatus; search?: string; skip: number; take: number }) {
  const where: Prisma.ContentPackageWhereInput = {
    status: q.status,
    ...(q.search
      ? {
          OR: [
            { captionFi: { contains: q.search, mode: 'insensitive' } },
            { articleTitleFi: { contains: q.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.contentPackage.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      skip: q.skip,
      take: q.take,
      select: {
        id: true,
        postId: true,
        status: true,
        captionFi: true,
        articleTitleFi: true,
        facebookPostUrl: true,
        articleUrl: true,
        completedAt: true,
        lastExportedAt: true,
        updatedAt: true,
        createdAt: true,
        video: { select: { id: true, storagePath: true, durationSec: true } },
        post: { select: { source: { select: { name: true } }, images: { take: 1, orderBy: { position: 'asc' }, select: { storagePath: true } } } },
      },
    }),
    prisma.contentPackage.count({ where }),
  ]);
  return {
    items: items.map(({ post, video, ...p }) => ({
      ...p,
      sourceName: post.source?.name ?? null,
      thumbnail: publicMediaUrl(post.images[0]?.storagePath),
      videoUrl: publicMediaUrl(video?.storagePath),
      videoId: video?.id ?? null,
    })),
    total,
  };
}

/** Posts that have everything approved but no package yet. */
export async function candidates() {
  const posts = await prisma.contentPost.findMany({
    where: {
      package: null,
      captionStatus: 'APPROVED',
      videos: { some: { status: 'READY' } },
      OR: [{ article: null }, { article: { status: 'APPROVED' } }],
    },
    orderBy: { updatedAt: 'desc' },
    take: 50,
    select: {
      id: true,
      finalCaption: true,
      updatedAt: true,
      source: { select: { name: true } },
      article: { select: { finnishTitle: true } },
      images: { take: 1, orderBy: { position: 'asc' }, select: { storagePath: true } },
    },
  });
  return posts.map(({ images, ...p }) => ({ ...p, thumbnail: publicMediaUrl(images[0]?.storagePath) }));
}

export async function setPackageStatus(id: string, status: 'COMPLETED' | 'READY', userId?: string) {
  const pkg = await prisma.contentPackage.findUnique({ where: { id } });
  if (!pkg) throw notFound('Content package');
  await prisma.contentPackage.update({ where: { id }, data: { status, completedAt: status === 'COMPLETED' ? new Date() : null } });
  await logHistory({
    postId: pkg.postId,
    entityType: 'package',
    entityId: id,
    action: status === 'COMPLETED' ? 'package_completed' : 'package_reopened',
    message: status === 'COMPLETED' ? 'Content package marked as completed (published manually)' : 'Content package reopened',
    userId,
  });
  await recomputeStatus(pkg.postId, userId);
  return getPackage(id);
}

export async function deletePackage(id: string, userId?: string) {
  const pkg = await prisma.contentPackage.findUnique({ where: { id } });
  if (!pkg) throw notFound('Content package');
  await prisma.contentPackage.delete({ where: { id } });
  await logHistory({ postId: pkg.postId, entityType: 'package', entityId: id, action: 'package_deleted', message: 'Content package deleted (content kept)', userId });
  await recomputeStatus(pkg.postId, userId);
}

/** Streams a ZIP with the video, caption, article (HTML + text) and metadata. */
export async function exportPackage(id: string, res: Response, userId?: string) {
  const pkg = await getPackage(id);
  const article = pkg.post.article;
  const folder = `package-${pkg.post.id}`;

  res.attachment(`${folder}.zip`);
  const zip = new ZipArchive({ zlib: { level: 6 } });
  zip.on('warning', (err: Error) => console.warn('[export]', err));
  zip.on('error', (err: Error) => {
    console.error('[export]', err);
    res.destroy(err);
  });
  zip.pipe(res);

  if (pkg.video?.storagePath) {
    const path = absolutePath(pkg.video.storagePath);
    const ext = path.split('.').pop() ?? 'mp4';
    if (existsSync(path)) zip.append(createReadStream(path), { name: `${folder}/video.${ext}` });
  }
  zip.append(pkg.captionFi ?? '', { name: `${folder}/caption-fi.txt` });
  if (pkg.articleTitleFi || pkg.articleContentFi) {
    const attribution = article?.attribution ? `\n<p><em>${article.attribution}</em></p>` : '';
    zip.append(`<h1>${pkg.articleTitleFi ?? ''}</h1>\n${pkg.articleContentFi ?? ''}${attribution}\n`, { name: `${folder}/article-fi.html` });
    zip.append(`${pkg.articleTitleFi ?? ''}\n\n${htmlToText(pkg.articleContentFi ?? '')}\n${article?.attribution ? `\n${article.attribution}\n` : ''}`, {
      name: `${folder}/article-fi.txt`,
    });
  }
  const links = [
    `Original Facebook post: ${pkg.facebookPostUrl ?? '-'}`,
    `Original article: ${pkg.articleUrl ?? '-'}`,
    `Source page: ${pkg.post.source?.url ?? '-'}`,
  ].join('\n');
  zip.append(`${links}\n`, { name: `${folder}/links.txt` });
  zip.append(
    JSON.stringify(
      {
        packageId: pkg.id,
        postId: pkg.post.id,
        status: pkg.status,
        completedAt: pkg.completedAt,
        exportedAt: new Date().toISOString(),
        captionFi: pkg.captionFi,
        article: {
          titleFi: pkg.articleTitleFi,
          seoTitle: article?.seoTitle ?? null,
          metaDescription: article?.metaDescription ?? null,
          slug: article?.slug ?? null,
          categories: article?.categories ?? [],
          tags: article?.tags ?? [],
          attribution: article?.attribution ?? null,
        },
        facebookPostUrl: pkg.facebookPostUrl,
        articleUrl: pkg.articleUrl,
        translationStatus: pkg.translationStatus,
        videoStatus: pkg.videoStatus,
        articleStatus: pkg.articleStatus,
        video: pkg.video ? { fileName: pkg.video.originalName, durationSec: pkg.video.durationSec, width: pkg.video.width, height: pkg.video.height } : null,
      },
      null,
      2,
    ),
    { name: `${folder}/metadata.json` },
  );
  await zip.finalize();
  await prisma.contentPackage.update({ where: { id }, data: { lastExportedAt: new Date() } });
  await logHistory({ postId: pkg.post.id, entityType: 'package', entityId: id, action: 'package_exported', message: 'Content package exported as ZIP', userId });
}
