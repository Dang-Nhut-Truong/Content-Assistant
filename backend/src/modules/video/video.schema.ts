import { z } from 'zod';

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optionalNumber = z.preprocess(emptyToNull, z.coerce.number().positive().nullable().optional());

export const templateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  category: z.string().trim().min(1).max(60).default('general'),
  prompt: z.string().trim().min(1, 'Prompt is required').max(10_000),
  isDefault: z.boolean().optional(),
});

export const updateTemplateSchema = templateSchema.partial();

export const createJobSchema = z.object({
  postId: z.string().min(1),
  imageId: z.preprocess(emptyToNull, z.string().nullable().optional()),
  templateId: z.preprocess(emptyToNull, z.string().nullable().optional()),
  prompt: z.string().trim().min(1, 'Prompt is required').max(10_000),
  notes: z.preprocess(emptyToNull, z.string().max(2000).nullable().optional()),
});

/** Multipart fields sent with a video file */
export const uploadFieldsSchema = z.object({
  postId: z.string().optional(),
  imageId: z.preprocess(emptyToNull, z.string().nullable().optional()),
  templateId: z.preprocess(emptyToNull, z.string().nullable().optional()),
  prompt: z.preprocess(emptyToNull, z.string().max(10_000).nullable().optional()),
  notes: z.preprocess(emptyToNull, z.string().max(2000).nullable().optional()),
  durationSec: optionalNumber,
  width: optionalNumber,
  height: optionalNumber,
});

export const updateVideoSchema = z.object({
  prompt: z.string().trim().min(1).max(10_000).optional(),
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
