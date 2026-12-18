import axios from 'axios';
import { env } from '../../../config/env.js';
import { AiError, parseJsonOutput, type AiProvider } from '../ai.types.js';
import { toAiError } from './openai.provider.js';

/** Google Gemini via the Generative Language REST API. */
export const geminiProvider: AiProvider = {
  id: 'gemini',
  label: 'Google Gemini',
  defaultModel: 'gemini-2.5-pro',
  credentialEnv: 'GEMINI_API_KEY',
  isConfigured: () => Boolean(env.GEMINI_API_KEY),

  async generateJson(req, model) {
    if (!this.isConfigured()) throw new AiError('GEMINI_API_KEY is not set', 'not_configured');
    try {
      const { data } = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          systemInstruction: { parts: [{ text: req.system }] },
          contents: [{ role: 'user', parts: [{ text: req.prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseJsonSchema: req.schema,
            maxOutputTokens: req.maxTokens ?? 16000,
          },
        },
        { headers: { 'x-goog-api-key': env.GEMINI_API_KEY }, timeout: env.AI_TIMEOUT_MS },
      );
      const candidate = data?.candidates?.[0];
      if (!candidate || candidate.finishReason === 'SAFETY' || data?.promptFeedback?.blockReason) {
        throw new AiError('The AI model declined to process this content', 'refused');
      }
      if (candidate.finishReason === 'MAX_TOKENS') throw new AiError('The AI response was cut off (content too long)', 'invalid_output');
      const text = (candidate.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('');
      return { data: parseJsonOutput(text, req.schema), model, provider: 'gemini' };
    } catch (err) {
      throw toAiError(err, 'Gemini');
    }
  },
};
