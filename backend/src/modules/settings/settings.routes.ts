import { Router } from 'express';
import { env } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { availableIntegrations } from '../collector/integrations/index.js';

export const settingsRouter = Router();

/** Non-secret configuration overview for the Settings page. */
settingsRouter.get('/', async (_req, res) => {
  let database = 'connected';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = 'unreachable';
  }
  res.json({
    // Translation runs in the browser with Chrome's built-in translator: nothing to configure here
    translator: { id: 'browser', label: 'Chrome built-in translator' },
    database,
    storage: { maxImageSizeMb: env.MAX_IMAGE_SIZE_MB, maxVideoSizeMb: env.MAX_VIDEO_SIZE_MB },
    googleFlowUrl: env.GOOGLE_FLOW_URL,
    collectorIntegrations: availableIntegrations(),
    environment: env.NODE_ENV,
  });
});

