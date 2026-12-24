import { z } from 'zod';

const kind = z.enum(['photo', 'video']).default('photo');

export const pageSchema = z.object({
  name: z.string().trim().min(1).max(120),
  /** Business Suite asset_id: digits only. */
  assetId: z.string().trim().regex(/^\d{5,25}$/, 'The asset_id is the number after asset_id= in the Business Suite address'),
  account: z.string().trim().max(120).nullish(),
});

export const updatePageSchema = pageSchema.partial();

export const planSchema = z.object({
  pageId: z.string().min(1),
  postIds: z.array(z.string().min(1)).min(1).max(50),
  kind,
});

export const markSchema = z.object({
  pageId: z.string().min(1),
  kind,
  items: z.array(z.object({ postId: z.string().min(1), scheduledAt: z.coerce.date() })).min(1).max(50),
});

export const listSchedulesSchema = z.object({
  postId: z.string().optional(),
});

export const candidatesSchema = z.object({
  kind,
  take: z.coerce.number().int().min(1).max(200).default(60),
});

export const slotsSchema = z.object({
  kind: z.enum(['photo', 'video']),
  slots: z.array(z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, 'Times are HH:MM')).min(1).max(24),
});
