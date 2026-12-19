import axios, { AxiosError } from 'axios';
import { env } from '../../../config/env.js';
import { AiError, parseJsonOutput, quotaError, TOO_LONG_TEXT, looksLikeQuota, truncatedError, type AiProvider } from '../ai.types.js';

/** OpenAI Chat Completions (also works with OpenAI-compatible endpoints via OPENAI_BASE_URL). */
export const openaiProvider: AiProvider = {
  id: 'openai',
  label: 'OpenAI (or compatible)',
  defaultModel: 'gpt-4.1',
  credentialEnv: 'OPENAI_API_KEY',
  isConfigured: () => Boolean(env.OPENAI_API_KEY),

  async generateJson(req, model) {
    if (!this.isConfigured()) throw new AiError('OPENAI_API_KEY is not set', 'not_configured');
    try {
      const { data } = await axios.post(
        `${env.OPENAI_BASE_URL.replace(/\/$/, '')}/chat/completions`,
        {
          model,
          messages: [
            { role: 'system', content: req.system },
            { role: 'user', content: req.prompt },
          ],
          max_completion_tokens: req.maxTokens ?? 16000,
          response_format: { type: 'json_schema', json_schema: { name: req.schemaName, schema: req.schema, strict: true } },
        },
        { headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` }, timeout: env.AI_TIMEOUT_MS },
      );
      const choice = data?.choices?.[0];
      if (choice?.message?.refusal) throw new AiError('The AI model declined to process this content', 'refused');
      if (choice?.finish_reason === 'length') throw truncatedError('OpenAI');
      return { data: parseJsonOutput(String(choice?.message?.content ?? ''), req.schema), model: data.model ?? model, provider: 'openai' };
    } catch (err) {
      throw toAiError(err, 'OpenAI');
    }
  },
};

export function toAiError(err: unknown, name: string): AiError {
  if (err instanceof AiError) return err;
  if (err instanceof AxiosError) {
    if (err.code === 'ECONNABORTED') {
      const why = err.message && !/^timeout of \d+ms exceeded$/.test(err.message) ? err.message : `${name} request timed out`;
      return new AiError(`${why}. The AI service is slow or stuck right now; it is retried automatically, or click Retry later.`, 'timeout');
    }
    const status = err.response?.status;
    const body = err.response?.data as { error?: { message?: string } | string; message?: string } | undefined;
    const detail = (typeof body?.error === 'string' ? body.error : body?.error?.message) ?? body?.message ?? err.message;
    if (looksLikeQuota(status, detail)) return quotaError(name, detail);
    if (status === 504 || (status !== undefined && status >= 520 && status <= 524)) {
      return new AiError(`${name} did not answer in time (${status}): its server is slow or overloaded right now. Try again, choose another engine, or lower TRANSLATE_CONCURRENCY.`, 'timeout');
    }
    if (status === 400 && TOO_LONG_TEXT.test(detail)) return new AiError(`${name}: the text is too long for this model (${detail.slice(0, 160)}). Choose a model with a larger context, or shorten / split the text.`, 'truncated');
    if (status === 401 || status === 403) return new AiError(`${name} rejected the API key (${status})`, 'not_configured');
    return new AiError(`${name} API error (${status ?? 'network'}): ${detail}`);
  }
  return new AiError(`${name} request failed: ${(err as Error).message}`);
}
