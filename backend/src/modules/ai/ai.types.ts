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
  id: 'anthropic' | 'openai' | 'gemini';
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
    public readonly kind: 'not_configured' | 'provider_error' | 'refused' | 'invalid_output' | 'timeout' = 'provider_error',
  ) {
    super(message);
    this.name = 'AiError';
  }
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
