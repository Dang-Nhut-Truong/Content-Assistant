import axios from 'axios';
import { env } from '../../../config/env.js';
import { AiError, parseJsonOutput, truncatedError, type AiProvider } from '../ai.types.js';
import { toAiError } from './openai.provider.js';

/** Temporary overload / rate limit: worth retrying after a short wait. */
const RETRYABLE = new Set([429, 500, 503]);
const RETRY_DELAYS_MS = [4000, 12000];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Google Gemini via the Generative Language REST API. */
export const geminiProvider: AiProvider = {
  id: 'gemini',
  label: 'Google Gemini',
  defaultModel: 'gemini-3.5-flash',
  credentialEnv: 'GEMINI_API_KEY',
  isConfigured: () => Boolean(env.GEMINI_API_KEY),

  async generateJson(req, model) {
    if (!this.isConfigured()) throw new AiError('GEMINI_API_KEY is not set', 'not_configured');
    try {
      const call = () => axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          systemInstruction: { parts: [{ text: req.system }] },
          contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseJsonSchema: req.schema,
            maxOutputTokens: req.maxTokens ?? 16000,
            // Gemini 3+ thinks before answering; a low level is enough for translation and uses far fewer tokens
            ...(/^gemini-[3-9]/.test(model) ? { thinkingConfig: { thinkingLevel: env.GEMINI_THINKING_LEVEL } } : {}),
          },
        },
        { headers: { 'x-goog-api-key': env.GEMINI_API_KEY }, timeout: env.AI_TIMEOUT_MS },
      );
      let data;
      for (let attempt = 0; ; attempt++) {
        try {
          ({ data } = await call());
          break;
        } catch (err) {
          const status = axios.isAxiosError(err) ? err.response?.status : undefined;
          if (!status || !RETRYABLE.has(status) || attempt >= RETRY_DELAYS_MS.length) throw err;
          await sleep(RETRY_DELAYS_MS[attempt]);
        }
      }
      const candidate = data?.candidates?.[0];
      if (!candidate || candidate.finishReason === 'SAFETY' || data?.promptFeedback?.blockReason) {
        throw new AiError('The AI model declined to process this content', 'refused');
      }
      if (candidate.finishReason === 'MAX_TOKENS') throw truncatedError(`Gemini (${model})`);
      const text = (candidate.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
      return { data: parseJsonOutput(text, req.schema), model, provider: 'gemini' };
    } catch (err) {
      throw toAiError(err, 'Gemini');
    }
  },
};
