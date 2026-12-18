import Anthropic from '@anthropic-ai/sdk';
import { env } from '../../../config/env.js';
import { AiError, parseJsonOutput, type AiProvider } from '../ai.types.js';

// Models that accept the server-side refusal fallback parameter
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: env.AI_TIMEOUT_MS }));

export const anthropicProvider: AiProvider = {
  id: 'anthropic',
  label: 'Anthropic Claude',
  defaultModel: 'claude-opus-5-5',
  credentialEnv: 'ANTHROPIC_API_KEY',
  isConfigured: () => Boolean(env.ANTHROPIC_API_KEY),

  async generateJson(req, model) {
    if (!this.isConfigured()) throw new AiError('ANTHROPIC_API_KEY is not set', 'not_configured');
    try {
      const useFallbacks = FALLBACK_MODELS.has(model);
      const stream = getClient().beta.messages.stream({
        model,
        max_tokens: req.maxTokens ?? 32000,
        system: req.system,
        messages: [{ role: 'user', content: req.prompt }],
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: req.schema as unknown as Record<string, unknown> } },
        ...(useFallbacks ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      });
      const message = await stream.finalMessage();

      if (message.stop_reason === 'refusal') {
        throw new AiError('The AI model declined to process this content', 'refused');
      }
      if (message.stop_reason === 'max_tokens') {
        throw new AiError('The AI response was cut off (content too long). Try summarising or splitting the text.', 'invalid_output');
      }
      const text = message.content
        .filter((b): b is Extract<typeof b, { type: 'text' }> => b.type === 'text')
        .map((b) => b.text)
        .join('');
      return { data: parseJsonOutput(text, req.schema), model: message.model, provider: 'anthropic' };
    } catch (err) {
      if (err instanceof AiError) throw err;
      if (err instanceof Anthropic.AuthenticationError) throw new AiError('Anthropic rejected the API key (401)', 'not_configured');
      if (err instanceof Anthropic.RateLimitError) throw new AiError('Anthropic rate limit reached - try again shortly');
      if (err instanceof Anthropic.APIConnectionTimeoutError) throw new AiError('Anthropic request timed out', 'timeout');
      if (err instanceof Anthropic.APIError) throw new AiError(`Anthropic API error (${err.status ?? 'network'}): ${err.message}`);
      throw new AiError(`Anthropic request failed: ${(err as Error).message}`);
    }
  },
};
