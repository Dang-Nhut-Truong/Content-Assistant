import { z } from 'zod';

/** The only translator: Chrome's built-in translator, run in the app page or the extension. */
export const captionEngineSchema = z.enum(['browser']);

/** A caption translated by Chrome's translator in the page: the server saves it as a new version. */
export const translateCaptionSchema = z.object({
  engine: captionEngineSchema.default('browser'),
  sourceLanguage: z.string().trim().min(2).max(10).optional(),
  /** Language it was translated into (default Finnish). */
  targetLanguage: z.string().trim().min(2).max(10).default('fi'),
  text: z.string().trim().min(1, 'The translation is empty').max(60_000),
});

/** An article translated by Chrome's translator in the page. */
export const translateArticleSchema = z.object({
  sourceLanguage: z.string().trim().min(2).max(10).optional(),
  title: z.string().trim().min(1).max(1000),
  content: z.string().trim().min(1).max(500_000),
});

export const manualCaptionSchema = z.object({ text: z.string().trim().min(1, 'Caption text is required').max(20_000) });

export const updateTranslationSchema = z.object({
  editedText: z.string().max(200_000).optional(),
  editedTitle: z.string().max(500).optional().nullable(),
  seoTitle: z.string().max(200).optional().nullable(),
  metaDescription: z.string().max(400).optional().nullable(),
  slug: z.string().max(200).optional().nullable(),
});

export const listTranslationsSchema = z.object({
  postId: z.string().optional(),
  kind: z.enum(['CAPTION', 'ARTICLE']).optional(),
});

export const queueSchema = z.object({
  search: z.string().trim().optional(),
  filter: z.enum(['all', 'caption_pending', 'caption_review', 'article_pending', 'article_review', 'failed', 'approved']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
