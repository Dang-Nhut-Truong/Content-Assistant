import { z } from 'zod';

const nullableText = (max: number) => z.string().max(max).optional().nullable();

export const createArticleSchema = z.object({
  postId: z.string().min(1),
  originalUrl: z.string().trim().url().optional().nullable(),
});

export const updateArticleSchema = z.object({
  originalUrl: z.string().trim().url().optional().nullable().or(z.literal('').transform(() => null)),
  originalTitle: nullableText(500),
  originalContent: nullableText(300_000),
  sourceName: nullableText(200),
  usagePermission: z.enum(['UNKNOWN', 'PERMITTED', 'SUMMARY_ONLY', 'OWN_CONTENT', 'NOT_PERMITTED']).optional(),
  finnishTitle: nullableText(500),
  finnishContent: nullableText(300_000),
  seoTitle: nullableText(200),
  metaDescription: nullableText(400),
  slug: nullableText(200),
  categories: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(50).optional(),
  attribution: nullableText(1000),
  featuredImageId: z.string().optional().nullable(),
});

export const extractSchema = z.object({
  url: z.string().trim().url(),
  includeContent: z.boolean().default(false),
});

export const listArticlesSchema = z.object({
  search: z.string().trim().optional(),
  status: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
