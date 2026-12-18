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
  ADMIN_EMAIL: z.string().email().default('admin@example.com'),
  ADMIN_PASSWORD: z.string().min(8).default('ChangeMe123!'),
  ADMIN_NAME: z.string().default('Administrator'),

  STORAGE_DIR: z.string().default('storage'),
  MAX_IMAGE_SIZE_MB: z.coerce.number().positive().default(15),
  MAX_VIDEO_SIZE_MB: z.coerce.number().positive().default(500),

  AI_PROVIDER: z.preprocess(emptyToUndefined, z.enum(['anthropic', 'openai', 'gemini']).default('anthropic')),
  AI_MODEL: optionalString,
  AI_TIMEOUT_MS: z.coerce.number().positive().default(180_000),
  ANTHROPIC_API_KEY: optionalString,
  OPENAI_API_KEY: optionalString,
  OPENAI_BASE_URL: z.preprocess(emptyToUndefined, z.string().url().default('https://api.openai.com/v1')),
  GEMINI_API_KEY: optionalString,

  FACEBOOK_OEMBED_ACCESS_TOKEN: optionalString,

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
