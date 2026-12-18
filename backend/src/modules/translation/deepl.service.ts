import axios from 'axios';
import { env } from '../../config/env.js';

/**
 * DeepL machine translation (https://developers.deepl.com). Used for captions as a backup when
 * the AI provider fails (quota, overload) or is not configured. Free keys end with ":fx" and use
 * the api-free host.
 */
export class DeeplError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'DeeplError';
  }
}

export const deeplConfigured = () => Boolean(env.DEEPL_API_KEY);
const isFreeKey = () => (env.DEEPL_API_KEY ?? '').endsWith(':fx');
const baseUrl = () => (isFreeKey() ? 'https://api-free.deepl.com' : 'https://api.deepl.com');

export function deeplStatus() {
  return { configured: deeplConfigured(), plan: deeplConfigured() ? (isFreeKey() ? 'free' : 'pro') : null, credentialEnv: 'DEEPL_API_KEY' };
}

/** App language codes → DeepL target codes (DeepL wants a regional variant for a few). */
const TARGET: Record<string, string> = { en: 'EN-US', pt: 'PT-PT', zh: 'ZH-HANS', no: 'NB' };
const SOURCE: Record<string, string> = { no: 'NB' };

const headers = () => ({ Authorization: `DeepL-Auth-Key ${env.DEEPL_API_KEY}` });

function toDeeplError(err: unknown): DeeplError {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status;
    const detail = (err.response?.data as { message?: string } | undefined)?.message ?? err.message;
    const hint =
      status === 403 ? 'invalid DeepL key' : status === 456 ? 'monthly DeepL character limit reached' : status === 429 ? 'too many requests' : detail;
    return new DeeplError(`DeepL error (${status ?? 'network'}): ${hint}`, status);
  }
  return new DeeplError(`DeepL error: ${(err as Error).message}`);
}

export async function deeplTranslate(text: string, opts: { targetLanguage: string; sourceLanguage?: string }) {
  if (!deeplConfigured()) throw new DeeplError('DEEPL_API_KEY is not set');
  const target = opts.targetLanguage.split('-')[0].toLowerCase();
  const source = opts.sourceLanguage && opts.sourceLanguage !== 'auto' ? opts.sourceLanguage.split('-')[0].toLowerCase() : undefined;
  const started = Date.now();
  try {
    const { data } = await axios.post(
      `${baseUrl()}/v2/translate`,
      {
        text: [text],
        target_lang: TARGET[target] ?? target.toUpperCase(),
        ...(source ? { source_lang: SOURCE[source] ?? source.toUpperCase() } : {}),
        preserve_formatting: true,
      },
      { headers: headers(), timeout: 60_000 },
    );
    const translation = data?.translations?.[0];
    if (!translation?.text) throw new DeeplError('DeepL returned no translation');
    return {
      text: translation.text as string,
      detectedSourceLanguage: (translation.detected_source_language as string | undefined)?.toLowerCase(),
      model: isFreeKey() ? 'deepl-free' : 'deepl-pro',
      durationMs: Date.now() - started,
    };
  } catch (err) {
    throw err instanceof DeeplError ? err : toDeeplError(err);
  }
}

export async function deeplUsage() {
  try {
    const { data } = await axios.get(`${baseUrl()}/v2/usage`, { headers: headers(), timeout: 15_000 });
    return { characterCount: data.character_count as number, characterLimit: data.character_limit as number };
  } catch (err) {
    throw toDeeplError(err);
  }
}
