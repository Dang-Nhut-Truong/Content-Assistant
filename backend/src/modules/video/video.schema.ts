import { z } from 'zod';

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optionalNumber = z.preprocess(emptyToNull, z.coerce.number().positive().nullable().optional());

export const templateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  category: z.string().trim().min(1).max(60).default('general'),
  prompt: z.string().trim().min(1, 'Prompt is required').max(20_000),
  isDefault: z.boolean().optional(),
});

export const updateTemplateSchema = templateSchema.partial();

export const createJobSchema = z.object({
  postId: z.string().min(1),
  imageId: z.preprocess(emptyToNull, z.string().nullable().optional()),
  templateId: z.preprocess(emptyToNull, z.string().nullable().optional()),
  prompt: z.string().trim().min(1, 'Prompt is required').max(20_000),
  notes: z.preprocess(emptyToNull, z.string().max(2000).nullable().optional()),
});

/** Multipart fields sent with a video file */
export const uploadFieldsSchema = z.object({
  postId: z.string().optional(),
  imageId: z.preprocess(emptyToNull, z.string().nullable().optional()),
  templateId: z.preprocess(emptyToNull, z.string().nullable().optional()),
  prompt: z.preprocess(emptyToNull, z.string().max(20_000).nullable().optional()),
  notes: z.preprocess(emptyToNull, z.string().max(2000).nullable().optional()),
  durationSec: optionalNumber,
  width: optionalNumber,
  height: optionalNumber,
});

export const updateVideoSchema = z.object({
  prompt: z.string().trim().min(1).max(20_000).optional(),
  notes: z.string().max(2000).optional().nullable(),
  status: z.enum(['PENDING', 'GENERATING', 'FAILED']).optional(),
  error: z.string().max(2000).optional().nullable(),
});

export const videoQueueSchema = z.object({
  filter: z.enum(['all', 'needs_video', 'in_progress', 'ready']).default('needs_video'),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

// ─── Automatic videos on Google Flow (Chrome extension) ──────
export const queueVideosSchema = z.object({
  postIds: z.array(z.string().min(1)).min(1).max(500),
  /** Only with one post: the image to make the video from (default: its first image). */
  imageId: z.preprocess(emptyToNull, z.string().nullable().optional()),
  /** Make a video even if the post already has one. */
  again: z.boolean().optional(),
});

export const stopVideosSchema = z.object({
  ids: z.union([z.array(z.string().min(1)).min(1).max(500), z.literal('all')]),
});

export const extVideoFailedSchema = z.object({
  error: z.string().trim().min(1).max(2000),
  /** Not the video's fault (e.g. out of credits): put it back in the queue. */
  requeue: z.boolean().optional(),
  /** Requeued, but the video may already be in that Flow project (tab closed): look there first. */
  keepFlow: z.boolean().optional(),
});

export const extRunFinishSchema = z.object({
  error: z.string().trim().max(1000).nullable().optional(),
});

export const extFlowUrlSchema = z.object({
  /** The Flow project the video was made in (one project per post). */
  url: z.string().trim().max(500).regex(/^https:\/\/(flow\.google\.com|labs\.google)\//, 'Not a Google Flow address'),
});

export const extRunStepSchema = z.object({
  /** What the extension is doing right now, shown in the app. */
  step: z.string().trim().max(300).optional(),
});
