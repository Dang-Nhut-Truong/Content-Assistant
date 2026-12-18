import type { Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { absolutePath, deleteStoredFile, persistUpload, publicMediaUrl } from '../../lib/storage.js';
import { badRequest, notFound } from '../../utils/http-error.js';
import { withImageUrl, withVideoUrl } from '../collector/posts.service.js';
import { logHistory, recomputeStatus } from '../workflow/workflow.service.js';
import type { createJobSchema, updateVideoSchema, uploadFieldsSchema } from './video.schema.js';

/**
 * Google Flow has no public API. The workflow is manual-assisted:
 * 1. create a "generation job" (records image + prompt, status GENERATING)
 * 2. the user generates the video in Google Flow and downloads it
 * 3. the user uploads the MP4 here → status READY
 * Everything Flow-specific is kept in this module so an API integration can replace step 2 later.
 */

async function assertPostRefs(postId: string, imageId?: string | null, templateId?: string | null) {
  const post = await prisma.contentPost.findUnique({ where: { id: postId }, select: { id: true } });
  if (!post) throw notFound('Post');
  if (imageId && !(await prisma.contentImage.findFirst({ where: { id: imageId, postId } }))) throw badRequest('Image does not belong to this post');
  if (templateId && !(await prisma.promptTemplate.findUnique({ where: { id: templateId } }))) throw badRequest('Prompt template not found');
}

export async function getVideo(id: string) {
  const video = await prisma.generatedVideo.findUnique({
    where: { id },
    include: { image: true, template: { select: { id: true, name: true } } },
  });
  if (!video) throw notFound('Video');
  return { ...withVideoUrl(video), image: video.image ? withImageUrl(video.image) : null };
}

export async function createJob(input: z.infer<typeof createJobSchema>, userId?: string) {
  await assertPostRefs(input.postId, input.imageId, input.templateId);
  const video = await prisma.generatedVideo.create({
    data: {
      postId: input.postId,
      imageId: input.imageId ?? null,
      templateId: input.templateId ?? null,
      prompt: input.prompt,
      notes: input.notes ?? null,
      status: 'GENERATING',
      startedAt: new Date(),
    },
  });
  if (input.templateId) await prisma.promptTemplate.update({ where: { id: input.templateId }, data: { usageCount: { increment: 1 } } });
  await logHistory({ postId: input.postId, entityType: 'video', entityId: video.id, action: 'video_generation_started', message: 'Video generation started in Google Flow', userId });
  await recomputeStatus(input.postId, userId);
  return getVideo(video.id);
}

async function selectIfFirst(postId: string, videoId: string) {
  const selected = await prisma.generatedVideo.count({ where: { postId, isSelected: true, status: 'READY' } });
  if (!selected) await selectVideo(videoId);
}

/** Uploads the generated video file, either for an existing job (videoId) or as a new record (fields.postId). */
export async function uploadVideo(
  file: Express.Multer.File | undefined,
  fields: z.infer<typeof uploadFieldsSchema>,
  videoId?: string,
  userId?: string,
) {
  if (!file) throw badRequest('No video file received (MP4, MOV or WEBM)');

  let existing = null;
  if (videoId) {
    existing = await prisma.generatedVideo.findUnique({ where: { id: videoId } });
    if (!existing) {
      await deleteStoredFile(file.path).catch(() => undefined);
      throw notFound('Video');
    }
  } else {
    if (!fields.postId) throw badRequest('postId is required');
    try {
      await assertPostRefs(fields.postId, fields.imageId, fields.templateId);
    } catch (err) {
      await deleteStoredFile(file.path).catch(() => undefined);
      throw err;
    }
  }

  const stored = await persistUpload(file, 'videos');
  const media = {
    originalName: stored.originalName,
    storagePath: stored.storagePath,
    mimeType: stored.mimeType,
    size: stored.size,
    durationSec: fields.durationSec ?? null,
    width: fields.width ? Math.round(fields.width) : null,
    height: fields.height ? Math.round(fields.height) : null,
    status: 'READY' as const,
    error: null,
    completedAt: new Date(),
  };

  let video;
  if (existing) {
    const oldPath = existing.storagePath;
    video = await prisma.generatedVideo.update({
      where: { id: existing.id },
      data: { ...media, notes: fields.notes ?? existing.notes, prompt: fields.prompt ?? existing.prompt },
    });
    if (oldPath && oldPath !== stored.storagePath) await deleteStoredFile(oldPath);
  } else {
    video = await prisma.generatedVideo.create({
      data: {
        ...media,
        postId: fields.postId!,
        imageId: fields.imageId ?? null,
        templateId: fields.templateId ?? null,
        prompt: fields.prompt ?? '(uploaded without prompt)',
        notes: fields.notes ?? null,
        startedAt: new Date(),
      },
    });
  }
  await selectIfFirst(video.postId, video.id);
  await logHistory({
    postId: video.postId,
    entityType: 'video',
    entityId: video.id,
    action: 'video_uploaded',
    message: `Generated video uploaded (${(stored.size / 1024 / 1024).toFixed(1)} MB)`,
    userId,
  });
  await recomputeStatus(video.postId, userId);
  return getVideo(video.id);
}

export async function updateVideo(id: string, input: z.infer<typeof updateVideoSchema>, userId?: string) {
  const video = await prisma.generatedVideo.findUnique({ where: { id } });
  if (!video) throw notFound('Video');
  if (input.status && video.status === 'READY') throw badRequest('Upload a new file instead of changing the status of a ready video');
  const data: Prisma.GeneratedVideoUpdateInput = { ...input };
  if (input.status === 'GENERATING') data.startedAt = new Date();
  await prisma.generatedVideo.update({ where: { id }, data });
  if (input.status) {
    await logHistory({
      postId: video.postId,
      entityType: 'video',
      entityId: id,
      action: input.status === 'FAILED' ? 'video_generation_failed' : 'video_status_changed',
      message: input.status === 'FAILED' ? `Video generation failed${input.error ? `: ${input.error}` : ''}` : `Video marked ${input.status}`,
      success: input.status !== 'FAILED',
      userId,
    });
  }
  await recomputeStatus(video.postId, userId);
  return getVideo(id);
}

export async function selectVideo(id: string, userId?: string) {
  const video = await prisma.generatedVideo.findUnique({ where: { id } });
  if (!video) throw notFound('Video');
  if (video.status !== 'READY') throw badRequest('Only ready videos can be selected for the package');
  await prisma.$transaction([
    prisma.generatedVideo.updateMany({ where: { postId: video.postId }, data: { isSelected: false } }),
    prisma.generatedVideo.update({ where: { id }, data: { isSelected: true } }),
  ]);
  if (userId) await logHistory({ postId: video.postId, entityType: 'video', entityId: id, action: 'video_selected', message: 'Video selected for the content package', userId });
}

export async function deleteVideo(id: string, userId?: string) {
  const video = await prisma.generatedVideo.findUnique({ where: { id } });
  if (!video) throw notFound('Video');
  await prisma.generatedVideo.delete({ where: { id } });
  await deleteStoredFile(video.storagePath);
  if (video.isSelected) {
    const next = await prisma.generatedVideo.findFirst({ where: { postId: video.postId, status: 'READY' }, orderBy: { completedAt: 'desc' } });
    if (next) await selectVideo(next.id);
  }
  await logHistory({ postId: video.postId, entityType: 'video', entityId: id, action: 'video_deleted', message: 'Video deleted', userId });
  await recomputeStatus(video.postId, userId);
}

export async function videoFile(id: string) {
  const video = await prisma.generatedVideo.findUnique({ where: { id } });
  if (!video?.storagePath) throw notFound('Video file');
  return { path: absolutePath(video.storagePath), video };
}

/** Posts for the Video Generator page. */
export async function videoQueue(q: { filter: string; search?: string; skip: number; take: number }) {
  const filters: Record<string, Prisma.ContentPostWhereInput> = {
    all: {},
    needs_video: { videos: { none: { status: 'READY' } } },
    in_progress: { videos: { some: { status: 'GENERATING' } } },
    ready: { videos: { some: { status: 'READY' } } },
  };
  const where: Prisma.ContentPostWhereInput = {
    AND: [
      filters[q.filter] ?? {},
      { images: { some: {} } },
      q.search ? { OR: [{ originalCaption: { contains: q.search, mode: 'insensitive' } }, { finalCaption: { contains: q.search, mode: 'insensitive' } }] } : {},
    ],
  };
  const [items, total] = await Promise.all([
    prisma.contentPost.findMany({
      where,
      orderBy: { collectedAt: 'desc' },
      skip: q.skip,
      take: q.take,
      select: {
        id: true,
        originalCaption: true,
        finalCaption: true,
        status: true,
        collectedAt: true,
        source: { select: { name: true } },
        images: { orderBy: { position: 'asc' }, select: { id: true, storagePath: true } },
        videos: { orderBy: { createdAt: 'desc' }, select: { id: true, status: true, isSelected: true } },
      },
    }),
    prisma.contentPost.count({ where }),
  ]);
  return {
    items: items.map((p) => ({ ...p, images: p.images.map((i) => ({ id: i.id, url: publicMediaUrl(i.storagePath) })) })),
    total,
  };
}
