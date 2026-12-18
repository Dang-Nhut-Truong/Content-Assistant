import clsx from 'clsx';
import type { ReactNode } from 'react';
import type { WorkflowStatus } from '@/types';
import { humanize, toneFor, WORKFLOW_META, type Tone } from '@/lib/status';

const TONES: Record<Tone, string> = {
  slate: 'bg-slate-100 text-slate-700 ring-slate-200',
  blue: 'bg-blue-50 text-blue-700 ring-blue-200',
  amber: 'bg-amber-50 text-amber-700 ring-amber-200',
  green: 'bg-green-50 text-green-700 ring-green-200',
  emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200',
  cyan: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
};

export function Badge({ tone = 'slate', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={clsx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', TONES[tone], className)}>
      {children}
    </span>
  );
}

export function WorkflowBadge({ status }: { status: WorkflowStatus }) {
  const meta = WORKFLOW_META[status];
  return (
    <Badge tone={meta.tone}>
      <span className="size-1.5 rounded-full bg-current opacity-70" />
      {meta.label}
    </Badge>
  );
}

/** Badge for any track status string (caption/video/article/package/translation). */
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <Badge tone={toneFor(status)}>{label ?? humanize(status)}</Badge>;
}
