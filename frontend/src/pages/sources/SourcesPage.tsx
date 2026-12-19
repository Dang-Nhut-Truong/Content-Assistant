import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ExternalLink, Newspaper, Pencil, Plus, RotateCcw, Rss, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { Badge, Button, Card, EmptyState, PageHeader, QueryState, SearchInput, useConfirm } from '@/components/ui';
import { useUrlState } from '@/hooks/useUrlState';
import { formatDate } from '@/lib/format';
import { del, errorMessage, get, patch, post } from '@/services/api';
import type { Source } from '@/types';
import { SourceFormModal } from './SourceFormModal';

export function SourcesPage() {
  const [filters, setFilters] = useUrlState({ search: '', active: '' });
  const [editing, setEditing] = useState<Source | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const confirm = useConfirm();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['sources', filters],
    queryFn: () => get<Source[]>('/sources', { search: filters.search || undefined, active: filters.active || undefined }),
  });

  const toggle = useMutation({
    mutationFn: (s: Source) => patch(`/sources/${s.id}`, { isActive: !s.isActive }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sources'] }),
    onError: (err) => toast.error(errorMessage(err)),
  });

  const remove = async (s: Source) => {
    const ok = await confirm({
      title: 'Delete source?',
      message: (
        <>
          <strong>{s.name}</strong> will be removed. Its {s.postCount} collected post(s) are kept but will no longer be linked to a source.
        </>
      ),
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await del(`/sources/${s.id}`);
      toast.success('Source deleted');
      qc.invalidateQueries({ queryKey: ['sources'] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const resetWalk = async (s: Source) => {
    const ok = await confirm({
      title: 'Start over next time?',
      message: 'The next run on this Page starts again from its first photo (photos already collected are still skipped).',
      confirmLabel: 'Start over',
    });
    if (!ok) return;
    try {
      await post(`/sources/${s.id}/reset-walk`);
      toast.success('The next run starts from the first photo');
      qc.invalidateQueries({ queryKey: ['sources'] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        title="Sources"
        description="Facebook Pages you collect content from"
        actions={<Button icon={<Plus className="size-4" />} onClick={() => { setEditing(null); setFormOpen(true); }}>Add source</Button>}
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <SearchInput value={filters.search} onChange={(search) => setFilters({ search })} placeholder="Search name, URL…" />
          <select className="field w-auto" value={filters.active} onChange={(e) => setFilters({ active: e.target.value })}>
            <option value="">All sources</option>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </select>
        </div>
        <QueryState query={query}>
          {(sources) =>
            sources.length === 0 ? (
              <EmptyState
                icon={<Rss className="size-6" />}
                title={filters.search || filters.active ? 'No matching sources' : 'No sources yet'}
                description="Add the Facebook Pages you follow to organise collected posts."
                action={<Button icon={<Plus className="size-4" />} onClick={() => setFormOpen(true)}>Add source</Button>}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr>
                      <th className="table-head">Source</th>
                      <th className="table-head">Posts</th>
                      <th className="table-head">Status</th>
                      <th className="table-head">Added</th>
                      <th className="table-head text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sources.map((s) => (
                      <tr key={s.id} className={clsx('hover:bg-slate-50', !s.isActive && 'opacity-60')}>
                        <td className="table-cell">
                          <div className="font-medium text-slate-900">{s.name}</div>
                          <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline">
                            {s.url.replace('https://www.', '')}
                            <ExternalLink className="size-3" />
                          </a>
                          {s.description && <p className="mt-0.5 max-w-md truncate text-xs text-slate-500">{s.description}</p>}
                        </td>
                        <td className="table-cell">
                          <Link to={`/posts?sourceId=${s.id}`} className="inline-flex items-center gap-1 text-slate-700 hover:text-brand-700">
                            <Newspaper className="size-3.5" /> {s.postCount}
                          </Link>
                          {s.walkHead && (
                            <p className="mt-0.5 text-xs text-slate-400" title={s.walkAt ? `Last run: ${formatDate(s.walkAt)}` : undefined}>
                              {s.walkDone ? 'All photos done · next run: new only' : 'Next run: goes on from last spot'}
                            </p>
                          )}
                        </td>
                        <td className="table-cell">
                          <button onClick={() => toggle.mutate(s)} title="Toggle active">
                            <Badge tone={s.isActive ? 'green' : 'slate'}>{s.isActive ? 'Active' : 'Inactive'}</Badge>
                          </button>
                        </td>
                        <td className="table-cell text-slate-500">{formatDate(s.createdAt, false)}</td>
                        <td className="table-cell">
                          <div className="flex justify-end gap-1">
                            <Link to={`/posts/new?page=${encodeURIComponent(s.url)}`}>
                              <Button variant="ghost" size="sm" icon={<Plus className="size-3.5" />}>Collect</Button>
                            </Link>
                            {s.walkHead && (
                              <Button variant="ghost" size="sm" aria-label="Start over" title="Start over from the first photo next time" icon={<RotateCcw className="size-3.5" />} onClick={() => resetWalk(s)} />
                            )}
                            <Button variant="ghost" size="sm" aria-label="Edit" icon={<Pencil className="size-3.5" />} onClick={() => { setEditing(s); setFormOpen(true); }} />
                            <Button variant="ghost" size="sm" aria-label="Delete" icon={<Trash2 className="size-3.5 text-red-500" />} onClick={() => remove(s)} />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </QueryState>
      </Card>
      <SourceFormModal open={formOpen} onClose={() => setFormOpen(false)} source={editing} />
    </>
  );
}
