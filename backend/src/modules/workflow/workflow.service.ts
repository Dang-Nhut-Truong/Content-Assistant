import type { Prisma, WorkflowStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { deriveStatus } from './workflow.status.js';

export interface HistoryEntry {
  postId?: string | null;
  entityType: 'post' | 'source' | 'translation' | 'video' | 'article' | 'package' | 'template' | 'image' | 'collect_job' | 'wordpress' | 'facebook';
  entityId?: string | null;
  action: string;
  message?: string;
  metadata?: Prisma.InputJsonValue;
  success?: boolean;
  userId?: string | null;
  fromStatus?: WorkflowStatus | null;
  toStatus?: WorkflowStatus | null;
}

export async function logHistory(entry: HistoryEntry) {
  try {
    await prisma.workflowHistory.create({
      data: {
        postId: entry.postId ?? null,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        action: entry.action,
        message: entry.message,
        metadata: entry.metadata,
        success: entry.success ?? true,
        userId: entry.userId ?? null,
        fromStatus: entry.fromStatus ?? null,
        toStatus: entry.toStatus ?? null,
      },
    });
  } catch (err) {
    // History must never break the main operation
    console.warn('[workflow] failed to write history', err);
  }
}

/**
 * Recomputes and persists the headline status of a post from its tracks.
 * Records a status-change entry in the workflow history when it changes.
 */
export async function recomputeStatus(postId: string, userId?: string | null, lastError?: string | null) {
  const post = await prisma.contentPost.findUnique({
    where: { id: postId },
    select: {
      status: true,
      captionStatus: true,
      articleUrl: true,
      videos: { select: { status: true }, orderBy: { createdAt: 'desc' } },
      article: { select: { status: true } },
      package: { select: { status: true } },
    },
  });
  if (!post) return null;

  const next = deriveStatus({
    captionStatus: post.captionStatus,
    videoStatuses: post.videos.map((v) => v.status),
    articleStatus: post.article?.status ?? (post.articleUrl ? 'DRAFT' : null),
    packageStatus: post.package?.status ?? null,
  });

  const data: Prisma.ContentPostUpdateInput = { status: next };
  if (lastError !== undefined) data.lastError = lastError;
  else if (next !== 'FAILED') data.lastError = null;

  await prisma.contentPost.update({ where: { id: postId }, data });

  if (next !== post.status) {
    await logHistory({
      postId,
      entityType: 'post',
      entityId: postId,
      action: 'status_changed',
      fromStatus: post.status,
      toStatus: next,
      message: `Status changed from ${post.status} to ${next}`,
      userId,
      success: next !== 'FAILED',
    });
  }
  return next;
}

export async function listHistory(params: {
  postId?: string;
  entityType?: string;
  success?: boolean;
  skip: number;
  take: number;
}) {
  const where: Prisma.WorkflowHistoryWhereInput = {
    postId: params.postId,
    entityType: params.entityType,
    success: params.success,
  };
  const [items, total] = await Promise.all([
    prisma.workflowHistory.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: params.skip,
      take: params.take,
      include: {
        user: { select: { id: true, name: true } },
        post: { select: { id: true, originalCaption: true } },
      },
    }),
    prisma.workflowHistory.count({ where }),
  ]);
  return { items, total };
}
