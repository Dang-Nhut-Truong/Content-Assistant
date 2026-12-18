import { Router } from 'express';
import { env } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { requireRole } from '../../middleware/auth.js';
import { aiStatus, generateJson } from '../ai/ai.service.js';
import { AiError } from '../ai/ai.types.js';
import { HttpError } from '../../utils/http-error.js';
import { availableIntegrations } from '../collector/integrations/index.js';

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
