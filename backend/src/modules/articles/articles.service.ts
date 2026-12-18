import type { ArticleStatus, Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { publicMediaUrl } from '../../lib/storage.js';
import { badRequest, conflict, notFound } from '../../utils/http-error.js';
import { slugify } from '../../utils/url.js';
import { withImageUrl } from '../collector/posts.service.js';
import { logHistory, recomputeStatus } from '../workflow/workflow.service.js';
import type { updateArticleSchema } from './articles.schema.js';

export async function getArticle(id: string) {
  const article = await prisma.article.findUnique({
    where: { id },
    include: {
      featuredImage: true,
      post: {
        select: {
          id: true,
          originalCaption: true,
          originalLanguage: true,
          articleUrl: true,
          postUrl: true,
          status: true,
          source: { select: { name: true } },
          images: { orderBy: { position: 'asc' } },
        },
      },
      translations: { orderBy: { version: 'desc' } },
    },
  });
  if (!article) throw notFound('Article');
  return {
    ...article,
    featuredImage: article.featuredImage ? withImageUrl(article.featuredImage) : null,
    post: { ...article.post, images: article.post.images.map(withImageUrl) },
  };
}

export async function listArticles(q: { search?: string; status?: string; skip: number; take: number }) {
  const statuses = q.status ? (q.status.split(',') as ArticleStatus[]) : undefined;
  const where: Prisma.ArticleWhereInput = {
    status: statuses ? { in: statuses } : undefined,
    ...(q.search
      ? {
          OR: [
            { originalTitle: { contains: q.search, mode: 'insensitive' } },
            { finnishTitle: { contains: q.search, mode: 'insensitive' } },
            { originalUrl: { contains: q.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.article.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      skip: q.skip,
      take: q.take,
      select: {
        id: true,
        postId: true,
        originalUrl: true,
        originalTitle: true,
        finnishTitle: true,
        status: true,
        usagePermission: true,
        categories: true,
        tags: true,
        updatedAt: true,
        approvedAt: true,
        originalContent: true,
        featuredImage: { select: { storagePath: true } },
        post: { select: { originalCaption: true, source: { select: { name: true } } } },
      },
    }),
    prisma.article.count({ where }),
  ]);
  return {
    items: items.map(({ originalContent, featuredImage, ...a }) => ({
      ...a,
      hasOriginalContent: Boolean(originalContent?.trim()),
      featuredImageUrl: publicMediaUrl(featuredImage?.storagePath),
    })),
    total,
  };
}

export async function createArticle(postId: string, originalUrl?: string | null, userId?: string) {
  const post = await prisma.contentPost.findUnique({ where: { id: postId }, include: { article: true } });
  if (!post) throw notFound('Post');
  if (post.article) throw conflict('This post already has an article', { articleId: post.article.id });
  const url = originalUrl ?? post.articleUrl;
  const article = await prisma.article.create({ data: { postId, originalUrl: url } });
  if (url && !post.articleUrl) await prisma.contentPost.update({ where: { id: postId }, data: { articleUrl: url } });
  await logHistory({ postId, entityType: 'article', entityId: article.id, action: 'article_created', message: 'Article draft created', userId });
  await recomputeStatus(postId, userId);
  return getArticle(article.id);
}

export async function updateArticle(id: string, input: z.infer<typeof updateArticleSchema>, userId?: string) {
  const article = await prisma.article.findUnique({ where: { id } });
  if (!article) throw notFound('Article');
  if (input.featuredImageId) {
    const img = await prisma.contentImage.findFirst({ where: { id: input.featuredImageId, postId: article.postId } });
    if (!img) throw badRequest('Featured image must be one of the post images');
  }
  const data: Prisma.ArticleUncheckedUpdateInput = { ...input };
  if (input.slug) data.slug = slugify(input.slug);
  if (input.categories) data.categories = [...new Set(input.categories)];
  if (input.tags) data.tags = [...new Set(input.tags)];

  // A manually written Finnish text on a draft makes it ready for review
  const hasFinnish = (input.finnishContent ?? article.finnishContent ?? '').replace(/<[^>]+>/g, '').trim().length > 0;
  if (hasFinnish && ['DRAFT', 'REJECTED', 'FAILED'].includes(article.status) && input.finnishContent !== undefined) {
    data.status = 'TRANSLATED';
  }

  await prisma.article.update({ where: { id }, data });
  if (input.originalUrl !== undefined) {
    await prisma.contentPost.update({ where: { id: article.postId }, data: { articleUrl: input.originalUrl } });
  }
  await logHistory({ postId: article.postId, entityType: 'article', entityId: id, action: 'article_saved', message: 'Article saved', userId });
  await recomputeStatus(article.postId, userId);
  return getArticle(id);
}

export async function setArticleStatus(id: string, action: 'approve' | 'reopen' | 'reject', userId?: string) {
  const article = await prisma.article.findUnique({ where: { id } });
  if (!article) throw notFound('Article');
  if (action === 'approve') {
    if (!article.finnishTitle?.trim() || !article.finnishContent?.replace(/<[^>]+>/g, '').trim()) {
      throw badRequest('Finnish title and content are required before approval');
    }
    if (article.usagePermission === 'NOT_PERMITTED') throw badRequest('Usage permission is "Not permitted" - the article cannot be approved');
  }
  const status: ArticleStatus = action === 'approve' ? 'APPROVED' : action === 'reject' ? 'REJECTED' : article.finnishContent ? 'TRANSLATED' : 'DRAFT';
  await prisma.article.update({
    where: { id },
    data: { status, approvedAt: action === 'approve' ? new Date() : null, slug: article.slug ?? (article.finnishTitle ? slugify(article.finnishTitle) : null) },
  });
  await logHistory({
    postId: article.postId,
    entityType: 'article',
    entityId: id,
    action: `article_${action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'reopened'}`,
    message: `Article ${action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'reopened for editing'}`,
    userId,
  });
  await recomputeStatus(article.postId, userId);
  return getArticle(id);
}

export async function deleteArticle(id: string, userId?: string) {
  const article = await prisma.article.findUnique({ where: { id } });
  if (!article) throw notFound('Article');
  await prisma.article.delete({ where: { id } });
  await prisma.contentPost.update({ where: { id: article.postId }, data: { articleUrl: null } });
  await logHistory({ postId: article.postId, entityType: 'article', entityId: id, action: 'article_deleted', message: 'Article removed from post', userId });
  await recomputeStatus(article.postId, userId);
}

export async function taxonomy() {
  const rows = await prisma.article.findMany({ select: { categories: true, tags: true } });
  const count = (key: 'categories' | 'tags') => {
    const map = new Map<string, number>();
    for (const r of rows) for (const v of r[key]) map.set(v, (map.get(v) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  };
  return { categories: count('categories'), tags: count('tags') };
}
