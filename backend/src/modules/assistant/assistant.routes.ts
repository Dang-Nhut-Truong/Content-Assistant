import { Router } from 'express';
import { env } from '../../config/env.js';
import { body } from '../../middleware/validate.js';
import { chatSchema } from './assistant.schema.js';
import * as service from './assistant.service.js';
import type { GeminiContent } from './gemini.js';

/** The in-app AI Assistant (Gemini with the app's own tools). */
export const assistantRouter = Router();

assistantRouter.get('/status', (_req, res) => res.json({ configured: Boolean(env.GEMINI_API_KEY), model: env.GEMINI_MODEL }));
assistantRouter.post('/chat', async (req, res) => {
  const input = body(req, chatSchema);
  res.json(await service.chat({ message: input.message, history: input.history as GeminiContent[] }));
});
