import { toast } from 'sonner';
import { errorCode, errorMessage } from '@/services/api';
import type { Translation } from '@/types';

/** Shows a translation failure; running out of quota and cut-off output get their own, longer-lived notice. */
export function toastTranslationError(err: unknown) {
  const code = errorCode(err);
  const message = errorMessage(err, 'Translation failed');
  if (code === 'AI_QUOTA') {
    toast.error('Translator out of tokens / quota', { description: message, duration: 20000 });
  } else if (code === 'AI_TRUNCATED') {
    toast.error('Translation incomplete - text too long for this model', { description: message, duration: 20000 });
  } else {
    toast.error(message);
  }
}

/** Warns when a finished translation looks shorter than the original (possible missing paragraphs). */
export function toastTranslationWarning(t: Translation) {
  if (t.warning) toast.warning('Check this translation', { description: t.warning, duration: 15000 });
}
