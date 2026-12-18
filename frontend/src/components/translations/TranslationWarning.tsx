import { AlertTriangle } from 'lucide-react';

/** Amber notice shown above a translation version that looks incomplete. */
export function TranslationWarning({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return (
    <div role="alert" className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <span>{text}</span>
    </div>
  );
}
