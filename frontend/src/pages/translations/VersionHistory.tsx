import clsx from 'clsx';
import { StatusBadge } from '@/components/ui';
import { formatDate } from '@/lib/format';
import type { Translation } from '@/types';

export function VersionHistory({ versions, selectedId, onSelect }: { versions: Translation[]; selectedId: string | null; onSelect: (t: Translation) => void }) {
  if (versions.length === 0) return <p className="text-sm text-slate-500">No translations yet.</p>;
  return (
    <ul className="space-y-1.5">
      {versions.map((t) => (
        <li key={t.id}>
          <button
            onClick={() => onSelect(t)}
            className={clsx(
              'w-full rounded-lg border px-3 py-2 text-left text-sm transition',
              selectedId === t.id ? 'border-brand-400 bg-brand-50' : 'border-slate-200 hover:bg-slate-50',
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-slate-800">v{t.version}{t.mode !== 'translate' && <span className="ml-1 font-normal text-slate-500">· {t.mode}</span>}</span>
              <StatusBadge status={t.status} />
            </div>
            <div className="mt-0.5 truncate text-xs text-slate-500">
              {t.provider === 'manual' ? 'Written manually' : t.provider === 'n/a' ? 'Failed attempt' : `${t.provider} · ${t.model}`} · {formatDate(t.createdAt)}
            </div>
            {t.error && <div className="mt-1 line-clamp-2 text-xs text-red-600">{t.error}</div>}
          </button>
        </li>
      ))}
    </ul>
  );
}
