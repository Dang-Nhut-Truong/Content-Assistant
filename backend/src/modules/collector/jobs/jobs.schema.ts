import { z } from 'zod';
import { isFacebookUrl } from '../../../utils/url.js';
import { captionEngineSchema } from '../../translation/translation.schema.js';

export const createJobSchema = z.object({
  pageUrl: z.string().trim().url('Must be a valid URL').refine(isFacebookUrl, 'Must be a Facebook Page URL'),
  count: z.coerce.number().int().min(1).max(500),
  autoTranslate: z.boolean().default(true),
  language: z.string().trim().min(2).max(10).default('auto'),
  targetLanguage: z.string().trim().min(2).max(10).default('fi'),
  translator: captionEngineSchema.default('browser'),
  requireArticle: z.boolean().default(true),
  /** Publish each article (translated) on this WordPress site; null = do not publish. */
  wpSiteId: z.string().optional().nullable(),
  /** Also make a video on Google Flow for each collected post. */
  makeVideos: z.boolean().default(false),
  /** Put the collected images in the Gemini queue (remade by hand on Gemini). */
  geminiQueue: z.boolean().default(false),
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
  /** Something to add to the run's message (e.g. images that Google Flow could not remake). */
  note: z.string().trim().max(500).optional(),
  /** How far the walk through the Page's photo viewer went (photos mode). */
  walk: z
    .object({
      photos: z.number().int().min(0),
      known: z.number().int().min(0),
      noArticle: z.number().int().min(0),
      reachedEnd: z.boolean(),
      /** Went on from the mark of the last run instead of starting over. */
      resumed: z.boolean().optional(),
      /** No old photos left to look at: only the new ones were needed. */
      upToDate: z.boolean().optional(),
    })
    .optional(),
});

export const extArticleSchema = z.object({ postId: z.string().min(1) });

/** Translations made in the browser by the extension (engine 'browser'). */
export const extTranslatedSchema = z.object({
  postId: z.string().min(1),
  caption: z.string().trim().min(1).max(60_000).optional(),
  captionError: z.preprocess((v) => (typeof v === 'string' ? v.trim().slice(0, 1000) : v), z.string().optional()),
  article: z
    .object({
      // Some pages give a whole paragraph as title: keep the start instead of refusing the post
      title: z.preprocess((v) => (typeof v === 'string' ? v.trim().slice(0, 300) : v), z.string().min(1)),
      content: z.preprocess((v) => (typeof v === 'string' ? v.trim().slice(0, 500_000) : v), z.string().min(1)),
      sourceUrl: z.string().trim().url().max(2000),
    })
    .optional(),
  articleError: z.preprocess((v) => (typeof v === 'string' ? v.trim().slice(0, 1000) : v), z.string().optional()),
});

const photoKey = z.string().trim().url().max(300);
export const extMarkSchema = z.object({
  head: photoKey.optional(),
  tail: photoKey.optional(),
  tailUrl: z.string().trim().url().max(2000).optional(),
  done: z.boolean().optional(),
});
