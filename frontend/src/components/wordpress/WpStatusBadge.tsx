import { CheckCircle2, CircleStop, Clock, ExternalLink, Loader2, XCircle } from 'lucide-react';
import type { WpStatus } from '@/types';

/** Compact WordPress state of a post, for tables: the new link, in progress, or failed. */
export function WpStatusBadge({ status, link, error }: { status: WpStatus | null; link: string | null; error: string | null }) {
  if (status === 'PUBLISHED' && link) {
    return (
      <a href={link} target="_blank" rel="noopener noreferrer" title={link} className="inline-flex max-w-[220px] items-center gap-1 text-xs font-medium text-emerald-700 hover:underline">
        <CheckCircle2 className="size-3.5 shrink-0" />
        <span className="truncate">{link.replace(/^https?:\/\/(www\.)?/, '')}</span>
        <ExternalLink className="size-3 shrink-0" />
      </a>
    );
  }
  if (status === 'QUEUED') return <span className="inline-flex items-center gap-1 text-xs text-slate-500"><Clock className="size-3.5" /> Waiting…</span>;
  if (status === 'PENDING') return <span className="inline-flex items-center gap-1 text-xs text-brand-600"><Loader2 className="size-3.5 animate-spin" /> Publishing…</span>;
  if (status === 'FAILED' && error?.startsWith('Stopped by you')) {
    return <span className="inline-flex items-center gap-1 text-xs text-slate-500" title={error}><CircleStop className="size-3.5" /> Stopped</span>;
  }
  if (status === 'FAILED') return <span className="inline-flex max-w-[220px] items-center gap-1 text-xs text-red-600" title={error ?? ''}><XCircle className="size-3.5 shrink-0" /><span className="truncate">{error ?? 'Failed'}</span></span>;
  return <span className="text-xs text-slate-400">—</span>;
}
