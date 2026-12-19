import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CircleStop, Image as ImageIcon, Newspaper, Plus, Trash2, Video } from 'lucide-react';
import { Button, Card, EmptyState, PageHeader, Pagination, QueryState, SearchInput, StatusBadge, WorkflowBadge, useConfirm } from '@/components/ui';
import { useUrlState } from '@/hooks/useUrlState';
import { TranslationRing } from '@/components/translations/TranslationRing';
import { WpStatusBadge } from '@/components/wordpress/WpStatusBadge';
import { formatDate, truncate } from '@/lib/format';
import { WORKFLOW_META, WORKFLOW_STATUSES } from '@/lib/status';
import { errorMessage, get, post } from '@/services/api';
import type { Paged, PostListItem, Source } from '@/types';

export function PostsPage() {
  const [f, setF] = useUrlState({ search: '', status: '', sourceId: '', from: '', to: '', page: '1' });
  const sources = useQuery({ queryKey: ['sources', 'all'], queryFn: () => get<Source[]>('/sources') });
  const query = useQuery({
    queryKey: ['posts', f],
    queryFn: () =>
      get<Paged<PostListItem>>('/posts', {
        search: f.search || undefined,
        status: f.status || undefined,
        sourceId: f.sourceId || undefined,
        from: f.from || undefined,
        to: f.to ? `${f.to}T23:59:59` : undefined,
        page: f.page,
      }),
    placeholderData: (prev) => prev,
    // Captions are being translated in the background: refresh until they are done
    refetchInterval: (q) => (q.state.data?.items.some((p) => p.captionStatus === 'PENDING' || p.wpStatus === 'PENDING' || p.wpStatus === 'QUEUED') ? 3000 : false),
  });
  const filtered = Boolean(f.search || f.status || f.sourceId || f.from || f.to);

  const qc = useQueryClient();
  const confirm = useConfirm();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const items = query.data?.items ?? [];
  const isRunning = (p: PostListItem) => p.captionStatus === 'PENDING' || p.wpStatus === 'PENDING' || p.wpStatus === 'QUEUED';
  const anyRunning = items.some(isRunning);
  const pageIds = items.map((p) => p.id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const toggle = (id: string) => setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const toggleAll = () => setSelected((prev) => { const next = new Set(prev); pageIds.forEach((id) => (allOnPage ? next.delete(id) : next.add(id))); return next; });
  const refresh = () => qc.invalidateQueries({ queryKey: ['posts'] });

  const stop = async (ids: string[] | 'all') => {
    setBusy(true);
    try {
      const r = await post<{ stopped: number }>('/posts/stop', { ids });
      toast.success(r.stopped ? `Stopped ${r.stopped} post(s)` : 'Nothing was running');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (ids: string[]) => {
    const ok = await confirm({
      title: ids.length === 1 ? 'Delete this post?' : `Delete ${ids.length} posts?`,
      message: 'The posts, their images, translations and articles are permanently deleted from this app (articles already published on WordPress stay there). Running translation or publishing is stopped first.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await post<{ deleted: number }>('/posts/delete', { ids });
      toast.success(`Deleted ${r.deleted} post(s)`);
      setSelected((prev) => { const next = new Set(prev); ids.forEach((id) => next.delete(id)); return next; });
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Collected posts"
        description="Every Facebook post you have collected, with its workflow status"
        actions={
          <div className="flex gap-2">
            {anyRunning && (
              <Button variant="secondary" icon={<CircleStop className="size-4" />} loading={busy} onClick={() => stop('all')}>
                Stop all translating &amp; publishing
              </Button>
            )}
            <Link to="/posts/new"><Button icon={<Plus className="size-4" />}>Collect post</Button></Link>
          </div>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <SearchInput value={f.search} onChange={(search) => setF({ search })} placeholder="Search captions, notes, URL…" />
          <select className="field w-auto" value={f.status} onChange={(e) => setF({ status: e.target.value })} aria-label="Status">
            <option value="">All statuses</option>
            {WORKFLOW_STATUSES.map((s) => (
              <option key={s} value={s}>{WORKFLOW_META[s].label}</option>
            ))}
          </select>
          <select className="field w-auto" value={f.sourceId} onChange={(e) => setF({ sourceId: e.target.value })} aria-label="Source">
            <option value="">All sources</option>
            {sources.data?.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <div className="flex items-center gap-1.5 text-sm text-slate-500">
            <input type="date" className="field w-auto" value={f.from} onChange={(e) => setF({ from: e.target.value })} aria-label="From date" />
            <span>–</span>
            <input type="date" className="field w-auto" value={f.to} onChange={(e) => setF({ to: e.target.value })} aria-label="To date" />
          </div>
          {filtered && (
            <Button variant="ghost" size="sm" onClick={() => setF({ search: '', status: '', sourceId: '', from: '', to: '' })}>
              Clear filters
            </Button>
          )}
        </div>
        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-brand-50/60 px-4 py-2 text-sm">
            <span className="font-medium text-slate-700">{selected.size} selected</span>
            <Button size="sm" variant="secondary" icon={<CircleStop className="size-3.5" />} disabled={busy} onClick={() => stop([...selected])}>
              Stop translating &amp; publishing
            </Button>
            <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} disabled={busy} onClick={() => remove([...selected])}>
              Delete
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear selection</Button>
          </div>
        )}
        <QueryState query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <EmptyState
                icon={<Newspaper className="size-6" />}
                title={filtered ? 'No posts match your filters' : 'No posts collected yet'}
                description={filtered ? 'Try different filters.' : 'Collect your first Facebook post with its caption and images.'}
                action={!filtered && <Link to="/posts/new"><Button icon={<Plus className="size-4" />}>Collect post</Button></Link>}
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr>
                        <th className="table-head w-10">
                          <input type="checkbox" className="size-4 accent-brand-600" checked={allOnPage} onChange={toggleAll} aria-label="Select all posts on this page" />
                        </th>
                        <th className="table-head">Post</th>
                        <th className="table-head">Source</th>
                        <th className="table-head">Caption</th>
                        <th className="table-head">WordPress</th>
                        <th className="table-head">Status</th>
                        <th className="table-head">Collected</th>
                        <th className="table-head"><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.items.map((p) => (
                        <tr key={p.id} className={selected.has(p.id) ? 'bg-brand-50/40' : 'hover:bg-slate-50'}>
                          <td className="table-cell w-10">
                            <input type="checkbox" className="size-4 accent-brand-600" checked={selected.has(p.id)} onChange={() => toggle(p.id)} aria-label="Select post" />
                          </td>
                          <td className="table-cell">
                            <Link to={`/posts/${p.id}`} className="flex items-center gap-3">
                              <div className="size-12 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                                {p.thumbnail ? <img src={p.thumbnail} alt="" className="size-full object-cover" loading="lazy" /> : <ImageIcon className="m-3.5 size-5 text-slate-300" />}
                              </div>
                              <div className="min-w-0">
                                <p className="max-w-xs truncate font-medium text-slate-800 hover:text-brand-700">{truncate(p.finalCaption ?? p.originalCaption, 70)}</p>
                                <p className="flex gap-3 text-xs text-slate-400">
                                  <span className="inline-flex items-center gap-1"><ImageIcon className="size-3" />{p.imageCount}</span>
                                  <span className="inline-flex items-center gap-1"><Video className="size-3" />{p.videoCount}</span>
                                </p>
                              </div>
                            </Link>
                          </td>
                          <td className="table-cell text-slate-600">{p.source?.name ?? '—'}</td>
                          <td className="table-cell">
                            {p.captionStatus === 'PENDING' ? (
                              <TranslationRing since={p.updatedAt} chars={p.originalCaption.length} />
                            ) : (
                              <StatusBadge status={p.captionStatus} />
                            )}
                          </td>
                          <td className="table-cell"><WpStatusBadge status={p.wpStatus} link={p.wpLink} error={p.wpError} /></td>
                          <td className="table-cell">
                            <WorkflowBadge status={p.status} />
                            {p.lastError && <p className="mt-1 max-w-[200px] truncate text-xs text-red-500" title={p.lastError}>{p.lastError}</p>}
                          </td>
                          <td className="table-cell whitespace-nowrap text-slate-500">{formatDate(p.collectedAt, false)}</td>
                          <td className="table-cell">
                            <div className="flex justify-end gap-1">
                              {isRunning(p) && (
                                <Button size="sm" variant="ghost" icon={<CircleStop className="size-3.5" />} disabled={busy} onClick={() => stop([p.id])} title="Stop translating and publishing this post">
                                  Stop
                                </Button>
                              )}
                              <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5 text-red-500" />} disabled={busy} onClick={() => remove([p.id])} aria-label="Delete post" title="Delete post" />
                            </div>
                          </td>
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
