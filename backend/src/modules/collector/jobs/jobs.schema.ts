import { z } from 'zod';
import { isFacebookUrl } from '../../../utils/url.js';
import { captionEngineSchema } from '../../translation/translation.schema.js';

export const createJobSchema = z.object({
  pageUrl: z.string().trim().url('Must be a valid URL').refine(isFacebookUrl, 'Must be a Facebook Page URL'),
  count: z.coerce.number().int().min(1).max(50),
  autoTranslate: z.boolean().default(true),
  language: z.string().trim().min(2).max(10).default('auto'),
  targetLanguage: z.string().trim().min(2).max(10).default('fi'),
  translator: captionEngineSchema.default('ai'),
  requireArticle: z.boolean().default(true),
  /** Publish each article (translated) on this WordPress site; null = do not publish. */
  wpSiteId: z.string().optional().nullable(),
});

export const extStartSchema = z.object({
  pageName: z.string().trim().max(200).optional(),
});

export const extFilterSchema = z.object({
  urls: z.array(z.string().trim().url()).max(500),
});

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

export const extPostSchema = z.object({
  postUrl: z.string().trim().url().refine(isFacebookUrl, 'Must be a Facebook URL'),
  caption: z.string().trim().max(20_000).default(''),
  articleUrl: z.preprocess(emptyToNull, z.string().trim().url().max(2000).nullable().optional()),
});

export const extCheckSchema = z.object({
  postUrl: z.string().trim().url(),
  caption: z.string().max(60000).optional().nullable(),
  articleUrl: z.string().trim().url().optional().nullable(),
  /** Every link found (Page comment first); the first one that opens is kept. */
  articleUrls: z.array(z.string().trim().url()).max(10).optional(),
});

export const extSkipSchema = z.object({
  postUrl: z.string().trim().url(),
  reason: z.enum(['no_article', 'empty']),
});

export const extFinishSchema = z.object({
  error: z.string().trim().max(1000).optional(),
  /** How far the walk through the Page's photo viewer went (photos mode). */
  walk: z
    .object({
      photos: z.number().int().min(0),
      known: z.number().int().min(0),
      noArticle: z.number().int().min(0),
      reachedEnd: z.boolean(),
    })
    .optional(),
});
