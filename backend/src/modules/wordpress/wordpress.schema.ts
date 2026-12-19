import { z } from 'zod';
import { captionEngineSchema } from '../translation/translation.schema.js';

export const siteSchema = z.object({
  name: z.string().trim().max(100).optional(),
  url: z.string().trim().min(4).max(300),
  username: z.string().trim().min(1).max(200),
  /** Normal password or an Application Password (Users → Profile in WordPress). */
  password: z.string().min(1).max(300),
});

export const updateSiteSchema = z.object({
  name: z.string().trim().max(100).optional(),
  url: z.string().trim().min(4).max(300).optional(),
  username: z.string().trim().min(1).max(200).optional(),
  /** Empty: keep the saved password. */
  password: z.string().max(300).optional(),
});

export const retryPublishSchema = z.object({
  siteId: z.string().optional(),
  /** Translator for the article: an AI provider id, "ai" (default provider) or "deepl". */
  engine: captionEngineSchema.optional(),
  targetLanguage: z.string().max(10).optional(),
});

export const publishSchema = z.object({
  siteId: z.string().min(1),
  postId: z.string().optional().nullable().transform((v) => v || undefined),
  sourceUrl: z.string().url().optional().nullable(),
  title: z.string().trim().min(1, 'The title is empty').max(500),
  content: z.string().trim().min(1, 'The content is empty').max(300_000),
  status: z.enum(['publish', 'draft']).default('publish'),
  categories: z.array(z.number().int().positive()).max(20).default([]),
  featuredImageId: z.string().optional().nullable(),
});

export const listPublicationsSchema = z.object({
  postId: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
});
