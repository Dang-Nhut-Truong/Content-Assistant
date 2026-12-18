import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, History } from 'lucide-react';
import clsx from 'clsx';
import { Badge, Card, EmptyState, PageHeader, Pagination, QueryState, WorkflowBadge } from '@/components/ui';
import { useUrlState } from '@/hooks/useUrlState';
import { formatDate, truncate } from '@/lib/format';
import { get } from '@/services/api';
import type { HistoryEntry, Paged } from '@/types';

const ENTITY_TYPES = ['post', 'source', 'image', 'translation', 'video', 'template', 'article', 'package'];

export function HistoryPage() {
  const [f, setF] = useUrlState({ entityType: '', success: '', page: '1' });
  const query = useQuery({
    queryKey: ['history', f],
    queryFn: () => get<Paged<HistoryEntry>>('/workflow/history', { entityType: f.entityType || undefined, success: f.success || undefined, page: f.page, pageSize: 30 }),
    placeholderData: (prev) => prev,
  });

  return (
    <>
      <PageHeader title="Workflow History" description="An audit trail of every operation and status change" />
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-slate-100 p-4">
          <select className="field w-auto" value={f.entityType} onChange={(e) => setF({ entityType: e.target.value })} aria-label="Type">
            <option value="">All types</option>
            {ENTITY_TYPES.map((t) => <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>)}
          </select>
          <select className="field w-auto" value={f.success} onChange={(e) => setF({ success: e.target.value })} aria-label="Result">
            <option value="">All results</option>
            <option value="true">Successful</option>
            <option value="false">Failed</option>
          </select>
        </div>
        <QueryState query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <EmptyState icon={<History className="size-6" />} title="No history" />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr>
                        <th className="table-head">When</th>
                        <th className="table-head">Event</th>
                        <th className="table-head">Post</th>
                        <th className="table-head">User</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.items.map((h) => (
                        <tr key={h.id} className={clsx(!h.success && 'bg-red-50/50')}>
                          <td className="table-cell whitespace-nowrap text-slate-500">{formatDate(h.createdAt)}</td>
                          <td className="table-cell">
                            <div className="flex items-center gap-2">
                              <Badge tone={h.success ? 'slate' : 'red'}>{h.entityType}</Badge>
                              <span className={clsx('text-sm', h.success ? 'text-slate-700' : 'text-red-700')}>{h.message ?? h.action}</span>
                            </div>
                            {h.fromStatus && h.toStatus && (
                              <div className="mt-1 flex items-center gap-1.5">
                                <WorkflowBadge status={h.fromStatus} />
                                <ArrowRight className="size-3 text-slate-400" />
                                <WorkflowBadge status={h.toStatus} />
                              </div>
                            )}
                          </td>
                          <td className="table-cell">
                            {h.post ? <Link to={`/posts/${h.post.id}`} className="text-sm text-brand-600 hover:underline">{truncate(h.post.originalCaption, 40)}</Link> : <span className="text-slate-400">—</span>}
                          </td>
                          <td className="table-cell text-slate-500">{h.user?.name ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onChange={(page) => setF({ page: String(page) })} />
              </>
            )
          }
        </QueryState>
      </Card>
    </>
  );
}
