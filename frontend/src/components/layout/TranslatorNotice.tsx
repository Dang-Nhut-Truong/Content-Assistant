import { Languages } from 'lucide-react';
import { browserTranslatorSupported } from '@/lib/browserTranslator';

/** Shown where translation is offered when this browser has no built-in translator. */
export function TranslatorNotice() {
  if (browserTranslatorSupported()) return null;
  return (
    <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
      <Languages className="mt-0.5 size-4 shrink-0" />
      <div>
        <strong>This browser has no built-in translator.</strong> Open the app in Chrome 138 or newer to translate. You can still write Finnish translations manually.
      </div>
    </div>
  );
}
