import { Link } from 'react-router';
import { KeyRound } from 'lucide-react';
import { useSettings } from '@/hooks/useSettings';

/** Shown wherever AI translation is offered but no provider is configured. */
export function AiSetupNotice() {
  const { data } = useSettings();
  if (!data || data.ai.configured) return null;
  if (data.deepl.configured) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
        <KeyRound className="mt-0.5 size-4 shrink-0" />
        <div>
          <strong>Captions are translated by DeepL.</strong> No AI provider is configured, so article translation (and SEO fields) is not available.{' '}
          <Link to="/settings" className="font-medium underline">Settings</Link>
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
      <KeyRound className="mt-0.5 size-4 shrink-0" />
      <div>
        <strong>AI translation is not configured.</strong> Set <code className="rounded bg-amber-100 px-1">{data.ai.credentialEnv}</code> in{' '}
        <code className="rounded bg-amber-100 px-1">backend/.env</code> and restart the backend.{' '}
        <Link to="/settings" className="font-medium underline">Setup guide</Link>. You can still write Finnish translations manually.
      </div>
    </div>
  );
}
