import { env } from '../../config/env.js';
import { HttpError } from '../../utils/http-error.js';

/** Gemini API (generateContent with function calling). The key stays on the server. */

export interface GeminiPart {
  text?: string;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
  /** Gemini 3 sends these with its parts: they must be sent back unchanged. */
  thoughtSignature?: string;
  thought?: boolean;
  [key: string]: unknown;
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface FunctionDeclaration {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
}

export class GeminiError extends HttpError {
  constructor(message: string, status = 502) {
    super(status, message, undefined, 'GEMINI_ERROR');
  }
}

export function assertConfigured() {
  if (!env.GEMINI_API_KEY) {
    throw new HttpError(503, 'The Assistant needs a Gemini API key: add GEMINI_API_KEY to backend/.env (from aistudio.google.com/apikey) and restart the backend.', undefined, 'ASSISTANT_NOT_CONFIGURED');
  }
}

/** Busy model (503 / 500): wait and try again, then the lighter model. */
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function generate(input: { system: string; contents: GeminiContent[]; tools: FunctionDeclaration[] }): Promise<GeminiContent> {
  assertConfigured();
  const tries = [env.GEMINI_MODEL, env.GEMINI_MODEL, env.GEMINI_MODEL, ...(env.GEMINI_MODEL === FALLBACK_MODEL ? [] : [FALLBACK_MODEL])];
  for (let i = 0; ; i++) {
    try {
      return await generateWith(tries[i], input);
    } catch (err) {
      const busy = err instanceof GeminiError && (err.status === 503 || err.status === 500 || /Could not reach/.test(err.message));
      if (!busy || i === tries.length - 1) throw err;
      await sleep(1500 * (i + 1));
    }
  }
}

async function generateWith(model: string, input: { system: string; contents: GeminiContent[]; tools: FunctionDeclaration[] }): Promise<GeminiContent> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY! },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: input.system }] },
        contents: input.contents,
        tools: [{ functionDeclarations: input.tools }],
        toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
        generationConfig: { temperature: 0.2 },
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (err) {
    throw new GeminiError(`Could not reach Gemini (${(err as Error).message})`);
  }
  const data = (await res.json().catch(() => ({}))) as {
    candidates?: { content?: GeminiContent; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
    error?: { message?: string; status?: string };
  };
  if (!res.ok) {
    const msg = data.error?.message || `HTTP ${res.status}`;
    if (res.status === 429) throw new GeminiError(`Gemini quota reached: ${msg}`, 429);
    if (res.status === 400 && /API key/i.test(msg)) throw new GeminiError('The Gemini API key is not valid. Check GEMINI_API_KEY in backend/.env.', 400);
    if (res.status === 403) throw new GeminiError(`Gemini refused the key: ${msg}`, 403);
    if (res.status === 503 || res.status === 500) throw new GeminiError(`Gemini is busy right now, try again in a moment (${msg})`, 503);
    throw new GeminiError(`Gemini: ${msg}`);
  }
  if (data.promptFeedback?.blockReason) throw new GeminiError(`Gemini blocked the request (${data.promptFeedback.blockReason})`, 400);
  const content = data.candidates?.[0]?.content;
  if (!content?.parts?.length) {
    const reason = data.candidates?.[0]?.finishReason;
    return { role: 'model', parts: [{ text: reason && reason !== 'STOP' ? `(Gemini stopped: ${reason})` : '(No answer)' }] };
  }
  return { role: 'model', parts: content.parts };
}
