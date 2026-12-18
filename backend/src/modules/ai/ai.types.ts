/** JSON Schema subset understood by all providers (objects of strings, all required, no extra keys). */
export interface JsonObjectSchema {
  type: 'object';
  properties: Record<string, { type: 'string'; description?: string }>;
  required: string[];
  additionalProperties: false;
}

export interface GenerateJsonRequest {
  system: string;
  prompt: string;
  schema: JsonObjectSchema;
  schemaName: string;
  maxTokens?: number;
}

export interface GenerateJsonResult {
  data: Record<string, string>;
  model: string;
  provider: string;
}

export interface AiProvider {
  id: 'anthropic' | 'openai' | 'gemini' | 'mistral' | 'groq' | 'openrouter' | 'custom';
  label: string;
  defaultModel: string;
  /** Name of the env var holding the credential (shown on the setup screen). */
  credentialEnv: string;
  isConfigured(): boolean;
  generateJson(req: GenerateJsonRequest, model: string): Promise<GenerateJsonResult>;
}

/** Raised when no real provider call can be made or the provider failed. Never swallowed into fake output. */
export class AiError extends Error {
  constructor(
    message: string,
    public readonly kind: 'not_configured' | 'provider_error' | 'refused' | 'invalid_output' | 'timeout' | 'quota' | 'truncated' = 'provider_error',
  ) {
    super(message);
    this.name = 'AiError';
  }
}

/** Text from an error body that means the account ran out of tokens, credit or quota. */
const QUOTA_TEXT = /quota|insufficient|balance|credit|exceed|exhaust|limit reached|rate.?limit|out of tokens|billing|budget|余额|额度/i;

/** Input larger than the model accepts (not a quota problem). */
export const TOO_LONG_TEXT = /context.?(length|window)|too (long|large)|maximum.{0,20}tokens|max_tokens/i;

export function looksLikeQuota(status: number | undefined, detail: string) {
  if (TOO_LONG_TEXT.test(detail)) return false;
  return status === 402 || status === 429 || (status !== undefined && status >= 400 && status < 500 && QUOTA_TEXT.test(detail));
}

/** The provider refused because the account is out of tokens / credit / daily quota. */
export function quotaError(name: string, detail?: string) {
  return new AiError(
    `${name} is out of tokens or quota${detail ? ` (${detail.replace(/\.$/, '').slice(0, 200)})` : ''}. Choose another engine in "Translate with", or wait until its quota resets / top up the account.`,
    'quota',
  );
}

/** The model stopped at its output limit, so the translation would be incomplete. */
export function truncatedError(name: string) {
  return new AiError(
    `${name} stopped before finishing: the text is longer than this model can output in one reply, so the translation would be incomplete. Nothing was saved as a finished translation. Choose a model with a larger output limit, or shorten / split the text.`,
    'truncated',
  );
}

/** Parses a JSON object out of model text (tolerates code fences) and checks required keys. */
export function parseJsonOutput(text: string, schema: JsonObjectSchema): Record<string, string> {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  let value: unknown;
  try {
    value = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end <= start) throw new AiError('The AI provider did not return valid JSON', 'invalid_output');
    try {
      value = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      throw new AiError('The AI provider did not return valid JSON', 'invalid_output');
    }
  }
  if (!value || typeof value !== 'object') throw new AiError('The AI provider returned an unexpected format', 'invalid_output');
  const obj = value as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const key of schema.required) {
    if (typeof obj[key] !== 'string') throw new AiError(`The AI output is missing the "${key}" field`, 'invalid_output');
    out[key] = obj[key] as string;
  }
  return out;
}
