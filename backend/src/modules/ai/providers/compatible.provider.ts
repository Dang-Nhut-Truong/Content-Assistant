import axios, { AxiosError } from 'axios';
import { env } from '../../../config/env.js';
import { AiError, parseJsonOutput, truncatedError, type AiProvider, type GenerateJsonRequest } from '../ai.types.js';
import { toAiError } from './openai.provider.js';

/**
 * Providers that speak the OpenAI Chat Completions API (Mistral, Groq, OpenRouter, custom endpoints). Structured
 * output is requested as a JSON schema; models that do not support it get plain JSON mode with the
 * schema in the prompt, and the result is validated either way.
 */
interface CompatibleConfig {
  id: AiProvider['id'];
  label: string;
  defaultModel: string;
  credentialEnv: string;
  baseUrl: string;
  key: () => string | undefined;
  headers?: Record<string, string>;
  /**
   * Receive the reply as a stream. Endpoints behind Cloudflare cut a request after 100 s without
   * any data (error 524); with streaming the text arrives piece by piece, so long replies get through.
   */
  stream?: () => boolean;
  /** Longest silence (no generated text) allowed in a streamed reply; default AI_TIMEOUT_MS. */
  streamIdleMs?: () => number;
  /** Extra request fields, e.g. a lower reasoning effort for faster replies. */
  extraBody?: () => Record<string, unknown>;
}

/** Reads an OpenAI-style SSE stream and rebuilds a normal (non-streamed) completion. */
async function readStream(stream: NodeJS.ReadableStream, fallbackModel: string, onData: () => void = () => undefined) {
  let buffer = '';
  let content = '';
  let finish: string | null = null;
  let model = fallbackModel;
  for await (const chunk of stream) {
    buffer += chunk.toString();
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const data = line.startsWith('data:') ? line.slice(5).trim() : '';
      if (!data || data === '[DONE]') continue;
      try {
        const json = JSON.parse(data);
        // An error inside the stream (e.g. 'servers overloaded'): surface it like an HTTP 503 so it is retried
        if (json.error) {
          const message = json.error.message ?? JSON.stringify(json.error);
          throw new AxiosError(message, 'ERR_STREAM', undefined, undefined, { status: 503, statusText: 'stream error', data: { error: { message } }, headers: {}, config: {} } as never);
        }
        model = json.model ?? model;
        const choice = json.choices?.[0];
        const piece = choice?.delta?.content ?? '';
        // Only generated text (or visible reasoning) shows the model is working; keep-alive pings do not
        if (piece || choice?.delta?.reasoning_content || choice?.delta?.reasoning) onData();
        content += piece;
        finish = choice?.finish_reason ?? finish;
      } catch (err) {
        if (err instanceof AxiosError) throw err;
      }
    }
  }
  return { model, choices: [{ message: { content }, finish_reason: finish }] };
}

/** Error bodies of streamed requests arrive as a stream too: read them so error handling sees the JSON. */
async function streamError(res: { status: number; data: NodeJS.ReadableStream; config: never; request: unknown; headers: never; statusText: string }) {
  let text = '';
  for await (const chunk of res.data) text += chunk.toString();
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    /* keep text */
  }
  return new AxiosError(`Request failed with status code ${res.status}`, 'ERR_BAD_RESPONSE', res.config, res.request, { ...res, data } as never);
}

/** Busy or slow servers: 5xx and Cloudflare 520-524 (524 = the provider took over 100 s). */
const RETRYABLE = new Set([429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);
const RETRY_DELAYS_MS = [4000, 12000];
/** Longest a streamed answer may take in total, even while data keeps arriving. */
const STREAM_MAX_MS = 15 * 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isSchemaUnsupported(err: unknown) {
  if (!(err instanceof AxiosError) || err.response?.status !== 400) return false;
  const text = JSON.stringify(err.response?.data ?? '').toLowerCase();
  return text.includes('response_format') || text.includes('json_schema') || text.includes('structured');
}

export function compatibleProvider(cfg: CompatibleConfig): AiProvider {
  return {
    id: cfg.id,
    label: cfg.label,
    defaultModel: cfg.defaultModel,
    credentialEnv: cfg.credentialEnv,
    isConfigured: () => Boolean(cfg.key()),

    async generateJson(req: GenerateJsonRequest, model: string) {
      if (!cfg.key()) throw new AiError(`${cfg.credentialEnv} is not set`, 'not_configured');
      const messages = (withSchemaInPrompt: boolean) => [
        {
          role: 'system',
          content: withSchemaInPrompt
            ? `${req.system}\n\nReply with one JSON object only, matching this JSON Schema:\n${JSON.stringify(req.schema)}`
            : req.system,
        },
        { role: 'user', content: req.prompt },
      ];
      const streaming = cfg.stream?.() ?? false;
      const post = async (strictSchema: boolean) => {
        // Streams are only cut when the provider goes silent (no data for AI_TIMEOUT_MS), never while it is
        // still writing, so a long article is not lost half way; STREAM_MAX_MS is a last-resort cap.
        const controller = new AbortController();
        const idleMs = cfg.streamIdleMs?.() ?? env.AI_TIMEOUT_MS;
        let idle: NodeJS.Timeout | undefined;
        const alive = () => {
          clearTimeout(idle);
          idle = setTimeout(() => controller.abort(new AxiosError(`${cfg.label} wrote nothing for ${Math.round(idleMs / 1000)} s`, 'ECONNABORTED')), idleMs);
        };
        const cap = setTimeout(() => controller.abort(new AxiosError(`${cfg.label} took longer than ${STREAM_MAX_MS / 60000} minutes`, 'ECONNABORTED')), STREAM_MAX_MS);
        if (streaming) alive();
        try {
        const res = await axios.post(
          `${cfg.baseUrl}/chat/completions`,
          {
            ...cfg.extraBody?.(),
            ...(streaming ? { stream: true } : {}),
            model,
            messages: messages(!strictSchema),
            max_tokens: req.maxTokens ?? 16000,
            response_format: strictSchema
              ? { type: 'json_schema', json_schema: { name: req.schemaName, schema: req.schema, strict: true } }
              : { type: 'json_object' },
          },
          {
            headers: { Authorization: `Bearer ${cfg.key()}`, ...cfg.headers },
            timeout: env.AI_TIMEOUT_MS,
            ...(streaming
              ? { responseType: 'stream' as const, validateStatus: () => true, signal: controller.signal }
              : {}),
          },
        );
        if (!streaming) return res;
        if (res.status >= 400) throw await streamError(res as never);
        return { data: await readStream(res.data, model, alive) };
        } catch (err) {
          // An abort from the idle timer / cap: report it as a timeout, not as a generic cancel
          if (controller.signal.aborted && controller.signal.reason instanceof AxiosError) throw controller.signal.reason;
          throw err;
        } finally {
          clearTimeout(idle);
          clearTimeout(cap);
        }
      };

      try {
        let strict = true;
        let data;
        for (let attempt = 0; ; attempt++) {
          try {
            ({ data } = await post(strict));
            break;
          } catch (err) {
            if (strict && isSchemaUnsupported(err)) {
              strict = false;
              continue;
            }
            const status = err instanceof AxiosError ? err.response?.status : undefined;
            if (!status || !RETRYABLE.has(status) || attempt >= RETRY_DELAYS_MS.length) throw err;
            await sleep(RETRY_DELAYS_MS[attempt]);
          }
        }
        const choice = data?.choices?.[0];
        if (choice?.finish_reason === 'length') throw truncatedError(`${cfg.label} (${model})`);
        if (choice?.finish_reason === 'content_filter') throw new AiError('The AI model declined to process this content', 'refused');
        const content = choice?.message?.content;
        const text = Array.isArray(content) ? content.map((p: { text?: string }) => p.text ?? '').join('') : String(content ?? '');
        return { data: parseJsonOutput(text, req.schema), model: data.model ?? model, provider: cfg.id };
      } catch (err) {
        throw toAiError(err, cfg.label);
      }
    },
  };
}

export const mistralProvider = compatibleProvider({
  id: 'mistral',
  label: 'Mistral AI',
  defaultModel: 'mistral-small-latest',
  credentialEnv: 'MISTRAL_API_KEY',
  baseUrl: 'https://api.mistral.ai/v1',
  key: () => env.MISTRAL_API_KEY,
});

export const groqProvider = compatibleProvider({
  id: 'groq',
  label: 'Groq',
  defaultModel: 'openai/gpt-oss-120b',
  credentialEnv: 'GROQ_API_KEY',
  baseUrl: 'https://api.groq.com/openai/v1',
  key: () => env.GROQ_API_KEY,
});

export const openrouterProvider = compatibleProvider({
  id: 'openrouter',
  label: 'OpenRouter',
  defaultModel: 'z-ai/glm-5.3:free',
  credentialEnv: 'OPENROUTER_API_KEY',
  baseUrl: 'https://openrouter.ai/api/v1',
  key: () => env.OPENROUTER_API_KEY,
  headers: { 'X-Title': 'Finnish Content Assistant' },
});

export const customProvider = compatibleProvider({
  id: 'custom',
  label: env.CUSTOM_LABEL,
  defaultModel: 'gpt-5.4-mini',
  credentialEnv: 'CUSTOM_API_KEY',
  baseUrl: (env.CUSTOM_BASE_URL ?? '').replace(/\/+$/, ''),
  key: () => (env.CUSTOM_BASE_URL ? env.CUSTOM_API_KEY : undefined),
  stream: () => env.CUSTOM_STREAM,
  // Without reasoning the first words arrive within seconds: a request silent for 90 s is stuck on a slow
  // upstream account, and a fresh request is faster than waiting. With reasoning the model thinks silently first.
  streamIdleMs: () => (env.CUSTOM_REASONING_EFFORT === 'none' ? Math.min(90_000, env.AI_TIMEOUT_MS) : env.AI_TIMEOUT_MS),
  extraBody: () => (env.CUSTOM_REASONING_EFFORT ? { reasoning_effort: env.CUSTOM_REASONING_EFFORT } : {}),
});
