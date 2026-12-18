import { Router } from 'express';
import { env } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { requireRole } from '../../middleware/auth.js';
import { aiStatus, generateJson } from '../ai/ai.service.js';
import { AiError } from '../ai/ai.types.js';
import { HttpError } from '../../utils/http-error.js';
import { availableIntegrations } from '../collector/integrations/index.js';
import { deeplConfigured, deeplStatus, deeplTranslate, deeplUsage } from '../translation/deepl.service.js';

export const settingsRouter = Router();

/** Non-secret configuration overview for the Settings page (never returns key values). */
settingsRouter.get('/', async (_req, res) => {
  let database = 'connected';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = 'unreachable';
  }
  res.json({
    ai: aiStatus(),
    deepl: deeplStatus(),
    database,
    storage: { maxImageSizeMb: env.MAX_IMAGE_SIZE_MB, maxVideoSizeMb: env.MAX_VIDEO_SIZE_MB },
    googleFlowUrl: env.GOOGLE_FLOW_URL,
    collectorIntegrations: availableIntegrations(),
    environment: env.NODE_ENV,
  });
});

/** Makes a tiny real call to the configured provider to verify credentials. */
settingsRouter.post('/ai/test', requireRole('ADMIN'), async (_req, res) => {
  try {
    const result = await generateJson({
      system: 'You are a translator. Return only the JSON requested.',
      prompt: 'Translate "Good morning, friends!" into Finnish.',
      schema: {
        type: 'object',
        properties: { translation: { type: 'string' } },
        required: ['translation'],
        additionalProperties: false,
      },
      schemaName: 'connection_test',
      maxTokens: 2000,
    });
    res.json({ ok: true, provider: result.provider, model: result.model, sample: result.data.translation, durationMs: result.durationMs });
  } catch (err) {
    if (err instanceof AiError) throw new HttpError(err.kind === 'not_configured' ? 503 : 502, err.message, { kind: err.kind }, 'AI_TEST_FAILED');
    throw err;
  }
});

/** Translates a short sentence with DeepL and reports the monthly character usage. */
settingsRouter.post('/deepl/test', requireRole('ADMIN'), async (_req, res) => {
  if (!deeplConfigured()) throw new HttpError(503, 'Set DEEPL_API_KEY in backend/.env and restart the server', undefined, 'DEEPL_NOT_CONFIGURED');
  try {
    const sample = await deeplTranslate('Good morning, friends!', { targetLanguage: 'fi' });
    const usage = await deeplUsage();
    res.json({ ok: true, sample: sample.text, model: sample.model, durationMs: sample.durationMs, ...usage });
  } catch (err) {
    throw new HttpError(502, (err as Error).message, undefined, 'DEEPL_TEST_FAILED');
  }
});
