import clsx from 'clsx';
import { ArrowRight } from 'lucide-react';
import { WorkflowBadge } from '@/components/ui';
import { formatDate } from '@/lib/format';
import type { HistoryEntry } from '@/types';

export function HistoryList({ items }: { items: HistoryEntry[] }) {
  if (items.length === 0) return <p className="py-6 text-center text-sm text-slate-500">No history yet.</p>;
  return (
    <ol className="relative space-y-4 border-l border-slate-200 pl-5">
      {items.map((h) => (
        <li key={h.id} className="relative">
          <span className={clsx('absolute -left-[25px] top-1.5 size-2.5 rounded-full ring-4 ring-white', h.success ? 'bg-brand-500' : 'bg-red-500')} />
          <p className={clsx('text-sm', h.success ? 'text-slate-700' : 'text-red-700')}>{h.message ?? h.action}</p>
          {h.fromStatus && h.toStatus && (
            <div className="mt-1 flex items-center gap-1.5">
              <WorkflowBadge status={h.fromStatus} />
              <ArrowRight className="size-3 text-slate-400" />
              <WorkflowBadge status={h.toStatus} />
            </div>
          )}
          <p className="mt-0.5 text-xs text-slate-400">
            {formatDate(h.createdAt)} · {h.action.replace(/_/g, ' ')}
            {h.user?.name && ` · ${h.user.name}`}
          </p>
        </li>
      ))}
    </ol>
  );
}
