import { config as loadDotenv } from 'dotenv';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const repoRoot = resolve(apiRoot, '..');

loadDotenv({ path: resolve(apiRoot, '.env'), quiet: true });

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const optionalString = z.preprocess(emptyToUndefined, z.string().optional());

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters (run `npm run setup`)'),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(168),
  /** Admin login: a username or an email. */
  ADMIN_EMAIL: z.string().trim().toLowerCase().min(1).default('admin'),
  ADMIN_PASSWORD: z.string().min(6).default('ChangeMe123!'),
  ADMIN_NAME: z.string().default('Administrator'),

  STORAGE_DIR: z.string().default('storage'),
  MAX_IMAGE_SIZE_MB: z.coerce.number().positive().default(15),
  MAX_VIDEO_SIZE_MB: z.coerce.number().positive().default(500),

  /** Collected posts published on WordPress at the same time; the rest wait in line. */
  TRANSLATE_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(2),

  FACEBOOK_OEMBED_ACCESS_TOKEN: optionalString,

  /** Gemini API (Google AI Studio) for the in-app Assistant. Server-side only. */
  GEMINI_API_KEY: optionalString,
  GEMINI_MODEL: z.preprocess(emptyToUndefined, z.string().default('gemini-flash-lite-latest')),

  /** Daily Facebook posting times suggested for photo and video posts (Vietnam time, HH:MM, comma separated). */
  FB_PHOTO_SLOTS: z.preprocess(emptyToUndefined, z.string().default('03:05,13:05,23:05')),
  FB_VIDEO_SLOTS: z.preprocess(emptyToUndefined, z.string().default('00:05,08:05,11:05,19:05')),

  GOOGLE_FLOW_URL: z.preprocess(emptyToUndefined, z.string().url().default('https://labs.google/fx/tools/flow')),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('❌ Invalid environment configuration (backend/.env):');
  for (const issue of parsed.error.issues) console.error(`   - ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
export const storageRoot = isAbsolute(env.STORAGE_DIR) ? env.STORAGE_DIR : resolve(repoRoot, env.STORAGE_DIR);
export const webDistDir = resolve(repoRoot, 'frontend', 'dist');
