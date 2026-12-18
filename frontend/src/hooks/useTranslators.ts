import { useSettings } from './useSettings';

/** An AI provider id (gemini, mistral, …), or "deepl" for DeepL machine translation (captions only). */
export type CaptionEngine = string;

export interface TranslatorOption {
  value: CaptionEngine;
  label: string;
  available: boolean;
}

/**
 * Translators the user can choose from: every AI provider (set-up ones first) plus DeepL for captions.
 * The default is the configured default provider, else the first one that is set up.
 */
export function useTranslators({ includeDeepl = true }: { includeDeepl?: boolean } = {}) {
  const { data } = useSettings();
  const ai: TranslatorOption[] = (data?.ai.available ?? [])
    .map((p) => ({ value: p.id, label: `${p.label} (${p.model ?? p.defaultModel})`, available: p.configured }))
    .sort((a, b) => Number(b.available) - Number(a.available));
  const deepl: TranslatorOption[] =
    includeDeepl && data ? [{ value: 'deepl', label: data.deepl.plan === 'pro' ? 'DeepL Pro' : 'DeepL Free', available: data.deepl.configured }] : [];
  const options = [...ai, ...deepl].sort((a, b) => Number(b.available) - Number(a.available));

  const preferred = data?.ai.configured ? data.ai.provider : undefined;
  const fallback: CaptionEngine = preferred ?? options.find((o) => o.available)?.value ?? data?.ai.provider ?? 'gemini';
  return {
    options,
    fallback,
    loaded: Boolean(data),
    isAvailable: (e: CaptionEngine) => options.some((o) => o.value === e && o.available),
    labelOf: (e: CaptionEngine) => options.find((o) => o.value === e)?.label ?? e,
  };
}
