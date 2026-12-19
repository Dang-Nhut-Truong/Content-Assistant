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

  /** Default AI provider (others can still be chosen per translation when their key is set). */
  AI_PROVIDER: z.preprocess(emptyToUndefined, z.enum(['anthropic', 'openai', 'gemini', 'mistral', 'groq', 'openrouter', 'custom']).default('anthropic')),
  AI_MODEL: optionalString,
  /** Per request; for streamed replies (CUSTOM_STREAM) it is the longest silence allowed, not the total time. */
  AI_TIMEOUT_MS: z.coerce.number().positive().default(180_000),
  /** Collected posts processed at the same time (caption + WordPress article each); the rest wait in line. */
  TRANSLATE_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(2),
  ANTHROPIC_API_KEY: optionalString,
  OPENAI_API_KEY: optionalString,
  OPENAI_BASE_URL: z.preprocess(emptyToUndefined, z.string().url().default('https://api.openai.com/v1')),
  GEMINI_API_KEY: optionalString,
  /** Gemini 3+ reasoning effort: 'low' keeps token use (and free-tier quota) small. */
  GEMINI_THINKING_LEVEL: z.enum(['minimal', 'low', 'medium', 'high']).default('low'),
  MISTRAL_API_KEY: optionalString,
  GROQ_API_KEY: optionalString,
  OPENROUTER_API_KEY: optionalString,
  /** Any other OpenAI-compatible endpoint (base URL ending in /v1). */
  CUSTOM_API_KEY: optionalString,
  CUSTOM_BASE_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),
  CUSTOM_LABEL: z.preprocess(emptyToUndefined, z.string().default('Custom AI')),
  /** Stream replies (avoids the 100 s Cloudflare cut-off, error 524). */
  CUSTOM_STREAM: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).default('true')).transform((v) => v === 'true'),
  /** Optional reasoning effort for reasoning models: none | minimal | low | medium | high ('none' is by far the fastest; translation needs no reasoning). */
  CUSTOM_REASONING_EFFORT: z.preprocess(emptyToUndefined, z.enum(['none', 'minimal', 'low', 'medium', 'high']).optional()),
  /** Per-provider model overrides (AI_MODEL applies to AI_PROVIDER). */
  ANTHROPIC_MODEL: optionalString,
  OPENAI_MODEL: optionalString,
  GEMINI_MODEL: optionalString,
  MISTRAL_MODEL: optionalString,
  GROQ_MODEL: optionalString,
  OPENROUTER_MODEL: optionalString,
  CUSTOM_MODEL: optionalString,
  /** DeepL key (free keys end with ":fx"): caption translator. */
  DEEPL_API_KEY: optionalString,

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
