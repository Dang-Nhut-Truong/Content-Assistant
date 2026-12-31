import { z } from 'zod';
import { isFacebookUrl } from '../../utils/url.js';

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

const optionalUrl = z.preprocess(emptyToNull, z.string().trim().url('Must be a valid URL').max(2000).nullable().optional());

export const postFieldsSchema = z.object({
  sourceId: z.preprocess(emptyToNull, z.string().max(40).nullable().optional()),
  postUrl: z.preprocess(
    emptyToNull,
    z.string().trim().url('Must be a valid URL').refine(isFacebookUrl, 'Must be a Facebook URL').nullable().optional(),
  ),
  originalCaption: z.string().trim().min(1, 'Original caption is required').max(20_000),
  originalLanguage: z.string().trim().min(2).max(10).default('en'),
  articleUrl: optionalUrl,
  collectedAt: z.preprocess(emptyToNull, z.coerce.date().nullable().optional()),
  notes: z.preprocess(emptyToNull, z.string().max(5000).nullable().optional()),
  collectionMethod: z.string().max(40).default('manual'),
});

export const updatePostSchema = postFieldsSchema.partial();

export const listPostsSchema = z.object({
  search: z.string().trim().optional(),
  status: z.string().optional(),
  sourceId: z.string().optional(),
  /** Media: posts with a made video, without one, with an AI-remade picture, or with the original only. */
  media: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['video', 'novideo', 'ai', 'original']).optional()),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  /** Only these posts (comma-separated ids), e.g. the ones the Assistant picked. */
  ids: z.string().max(12_000).optional().transform((v) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 300) : undefined)),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const previewSchema = z.object({ url: z.string().trim().url() });

export const reorderImagesSchema = z.object({ imageIds: z.array(z.string()).min(1) });

export const postIdsSchema = z.object({ ids: z.array(z.string().min(1)).min(1).max(500) });
export const stopPostsSchema = z.object({ ids: z.union([z.array(z.string().min(1)).min(1).max(500), z.literal('all')]) });
