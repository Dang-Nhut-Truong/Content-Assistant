import { z } from 'zod';

const AI_ENGINES = ['ai', 'anthropic', 'openai', 'gemini', 'mistral', 'groq', 'openrouter', 'custom'] as const;
/** "ai" = the default AI provider; a provider id = that provider; "deepl" = DeepL (captions only). */
export const aiEngineSchema = z.enum(AI_ENGINES);

export const captionEngineSchema = z.enum([...AI_ENGINES, 'deepl']);

export const translateCaptionSchema = z.object({
  engine: captionEngineSchema.default('ai'),
  instructions: z.string().trim().max(2000).optional().nullable(),
  sourceLanguage: z.string().trim().min(2).max(10).optional(),
  /** Language to translate into (default Finnish). */
  targetLanguage: z.string().trim().min(2).max(10).default('fi'),
});

export const translateArticleSchema = z.object({
  engine: aiEngineSchema.default('ai'),
  mode: z.enum(['translate', 'rewrite', 'summarize']).default('translate'),
  instructions: z.string().trim().max(2000).optional().nullable(),
  sourceLanguage: z.string().trim().min(2).max(10).optional(),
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
