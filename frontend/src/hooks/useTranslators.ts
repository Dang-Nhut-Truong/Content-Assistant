import { BROWSER_ENGINE, browserTranslatorSupported } from '@/lib/browserTranslator';

/** The translator: Chrome's built-in translator (the only one). */
export type CaptionEngine = typeof BROWSER_ENGINE;

/** Whether this browser has Chrome's built-in translator (Translator API, Chrome 138+). */
export function useTranslators() {
  const available = browserTranslatorSupported();
  return { engine: BROWSER_ENGINE as CaptionEngine, available, label: 'Chrome built-in translator' };
}
