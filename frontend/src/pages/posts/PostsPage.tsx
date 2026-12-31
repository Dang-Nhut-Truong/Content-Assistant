import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FillBusinessSuiteModal } from '@/components/facebook/FillBusinessSuiteModal';
import { CalendarClock, CircleStop, Languages, Sparkles, Clapperboard, Image as ImageIcon, Newspaper, Plus, Trash2, Video } from 'lucide-react';
import { FlowVideoBar, FLOW_STATUS_KEY } from '@/components/videos/FlowVideoBar';
import { makeVideos } from '@/lib/flowVideo';
import { translateInBrowser } from '@/lib/browserTranslator';
import { translateAndPublish } from '@/lib/publishInBrowser';
import { useTranslators } from '@/hooks/useTranslators';
import { PICKED_POSTS_KEY, PICKED_SELECTION_KEY } from '@/lib/storageKeys';
import { Button, Card, EmptyState, PageHeader, Pagination, QueryState, SearchInput, StatusBadge, useConfirm } from '@/components/ui';
import { useUrlState } from '@/hooks/useUrlState';
import { TranslationRing } from '@/components/translations/TranslationRing';
import { WpStatusBadge } from '@/components/wordpress/WpStatusBadge';
import { formatDate, truncate } from '@/lib/format';
import { errorMessage, get, post } from '@/services/api';
import type { Paged, PostDetail, PostListItem, Source } from '@/types';

/** All the picked posts, or the choice the user made on this same list before a reload. */
function firstSelection(pickedIds: string[] | null): Set<string> {
  if (!pickedIds) return new Set();
  try {
    const saved = JSON.parse(sessionStorage.getItem(PICKED_SELECTION_KEY) ?? 'null') as { of: string; ids: string[] } | null;
    if (saved && saved.of === pickedIds.join(',')) return new Set(saved.ids);
  } catch { /* use the picked posts */ }
  return new Set(pickedIds);
}

export function PostsPage() {
  const [f, setF] = useUrlState({ search: '', sourceId: '', media: '', day: '', page: '1', picked: '' });
  // Posts picked by the Assistant: only those, selected
  const pickedIds = useMemo<string[] | null>(() => {
    if (!f.picked) return null;
    try {
      return JSON.parse(sessionStorage.getItem(PICKED_POSTS_KEY) ?? '[]') as string[];
    } catch {
      return [];
    }
  }, [f.picked]);
  const sources = useQuery({ queryKey: ['sources', 'all'], queryFn: () => get<Source[]>('/sources') });
  const query = useQuery({
    queryKey: ['posts', f],
    queryFn: () =>
      get<Paged<PostListItem>>('/posts', {
        search: f.search || undefined,
        sourceId: f.sourceId || undefined,
        media: f.media || undefined,
        // The chosen day, from 00:00 to 23:59 on this computer's clock
        from: f.day ? new Date(`${f.day}T00:00:00`).toISOString() : undefined,
        to: f.day ? new Date(`${f.day}T23:59:59.999`).toISOString() : undefined,
        page: f.page,
        ...(pickedIds ? { ids: pickedIds.join(','), pageSize: 100 } : {}),
      }),
    placeholderData: (prev) => prev,
    // Captions are being translated in the background: refresh until they are done
    refetchInterval: (q) => (q.state.data?.items.some((p) => p.captionStatus === 'PENDING' || p.wpStatus === 'PENDING' || p.wpStatus === 'QUEUED') ? 3000 : false),
  });
  const filtered = Boolean(f.search || f.sourceId || f.media || f.day);

  const qc = useQueryClient();
  const confirm = useConfirm();
  // Picked by the Assistant: all selected when opened, then the user's own choice
  const [selected, setSelected] = useState<Set<string>>(() => firstSelection(pickedIds));
  const [busy, setBusy] = useState(false);
  const [fbOpen, setFbOpen] = useState(false);
  const translators = useTranslators();
  const [progress, setProgress] = useState<string | null>(null);

  /**
   * Translates the caption (if not yet translated) and publishes the article on WordPress (if not yet
   * published) of each post, one after the other, with Chrome's translator in this page.
   */
  const translatePublish = async (ids: string[]) => {
    setBusy(true);
    let captions = 0, published = 0;
    const failed: string[] = [];
    try {
      for (const [i, id] of ids.entries()) {
        const step = `${i + 1}/${ids.length}`;
        try {
          const d = await get<PostDetail>(`/posts/${id}`);
          const source = d.collectSettings?.language ?? d.originalLanguage;
          const target = d.collectSettings?.targetLanguage ?? 'fi';
          const hasCaption = d.translations.some((t) => t.kind === 'CAPTION' && t.targetLanguage.slice(0, 2) === target.slice(0, 2) && t.status !== 'FAILED' && t.status !== 'REJECTED');
          if (!hasCaption && d.originalCaption.trim()) {
            setProgress(`${step} · translating the caption…`);
            const [text] = await translateInBrowser([d.originalCaption], { source, target });
            await post(`/translations/caption/${id}`, { engine: translators.engine, targetLanguage: target, text });
            captions++;
          }
          const busyWp = d.wpStatus === 'PENDING' || d.wpStatus === 'QUEUED';
          if (d.articleUrl && d.wpStatus !== 'PUBLISHED' && !busyWp) {
            await translateAndPublish(id, { source, target, onStatus: (s) => setProgress(`${step} · ${s}`) });
            published++;
          }
        } catch (err) {
          failed.push(errorMessage(err));
        }
        refresh();
      }
      toast.success(`Captions translated: ${captions} · articles sent to WordPress: ${published}`, {
        description: failed.length ? `${failed.length} failed: ${[...new Set(failed)].slice(0, 3).join(' · ')}` : undefined,
        duration: failed.length ? 15000 : 5000,
      });
    } finally {
      setProgress(null);
      setBusy(false);
    }
  };
  const queueGemini = async (postIds: string[]) => {
    try {
      const r = await post<{ queued: number }>('/gemini-queue', { postIds });
      toast.success(r.queued ? `${r.queued} image(s) added to the Image queue` : 'No image to add (already remade?)');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  // The user's choice on a picked list is kept in this tab, so a reload does not tick everything again
  useEffect(() => {
    if (pickedIds) sessionStorage.setItem(PICKED_SELECTION_KEY, JSON.stringify({ of: pickedIds.join(','), ids: [...selected] }));
  }, [pickedIds, selected]);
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

  const video = async (ids: string[]) => {
    setBusy(true);
    try {
      const r = await makeVideos(ids);
      const why = r.skipped.length ? ` (${r.skipped.length} skipped: ${[...new Set(r.skipped.map((x) => x.reason))].join(', ')})` : '';
      if (r.queued) toast.success(`${r.queued} video(s) queued${r.started === 'running' ? ' — added to the videos being made' : ' — making them on Google Flow'}${why}`);
      else toast.info(`No video queued${why}`);
      setSelected(new Set());
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      qc.invalidateQueries({ queryKey: FLOW_STATUS_KEY });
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
        description="Every Facebook post you have collected"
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
      <div className="mb-4 empty:hidden"><FlowVideoBar /></div>
      {pickedIds && (
        <div className="mb-4 flex items-center gap-3 rounded-lg border border-brand-200 bg-brand-50 px-4 py-2 text-sm text-brand-800">
          <span className="flex-1">Showing the {pickedIds.length} post(s) picked by the Assistant (all selected).</span>
          <Button size="sm" variant="ghost" onClick={() => { setSelected(new Set()); setF({ picked: '' }); }}>Show all posts</Button>
        </div>
      )}
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <SearchInput value={f.search} onChange={(search) => setF({ search })} placeholder="Search captions, notes, URL…" />
          <select className="field w-auto" value={f.sourceId} onChange={(e) => setF({ sourceId: e.target.value })} aria-label="Source">
            <option value="">All sources</option>
            {sources.data?.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <select className="field w-auto" value={f.media} onChange={(e) => setF({ media: e.target.value })} aria-label="Media" title="Filter by picture or video">
            <option value="">All media</option>
            <option value="video">With video</option>
            <option value="novideo">No video yet</option>
            <option value="ai">AI image (remade)</option>
            <option value="original">Original image only</option>
          </select>
          <div className="flex items-center gap-1.5 text-sm text-slate-500">
            <input type="date" className="field w-auto" value={f.day} max={todayLocal()} onChange={(e) => setF({ day: e.target.value })} aria-label="Collected on" title="Show only the posts collected on this day" />
            {f.day && (
              <button type="button" onClick={() => setF({ day: '' })} className="rounded px-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="All days" title="All days">
                ✕
              </button>
            )}
          </div>
          {filtered && (
            <Button variant="ghost" size="sm" onClick={() => setF({ search: '', sourceId: '', media: '', day: '' })}>
              Clear filters
            </Button>
          )}
        </div>
        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-brand-50/60 px-4 py-2 text-sm">
            <span className="font-medium text-slate-700">{selected.size} selected</span>
            <Button size="sm" icon={<Languages className="size-3.5" />} disabled={busy || !translators.available} loading={Boolean(progress)} onClick={() => void translatePublish([...selected])} title={translators.available ? 'Translate the captions not yet translated and publish the articles not yet on WordPress (Chrome translator, one post at a time)' : 'Needs Chrome 138 or newer'}>
              {progress ?? 'Translate & publish'}
            </Button>
            <Button size="sm" icon={<Clapperboard className="size-3.5" />} disabled={busy} onClick={() => video([...selected])} title="Make one video per post on Google Flow, from its first image">
              Make videos
            </Button>
            <Button size="sm" icon={<CalendarClock className="size-3.5" />} disabled={busy} onClick={() => setFbOpen(true)} title="Fill Meta Business Suite's bulk tool of a Page with these posts; you post them there">
              Fill Business Suite
            </Button>
            <Button size="sm" variant="secondary" icon={<Sparkles className="size-3.5" />} disabled={busy} onClick={() => void queueGemini([...selected])} title="Put the images of these posts in the Image queue">
              Queue images
            </Button>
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
                  <table className="w-full whitespace-nowrap">
                    <thead>
                      <tr>
                        <th className="table-head w-10">
                          <input type="checkbox" className="size-4 accent-brand-600" checked={allOnPage} onChange={toggleAll} aria-label="Select all posts on this page" />
                        </th>
                        <th className="table-head">Post</th>
                        <th className="table-head">Caption</th>
                        <th className="table-head">WordPress</th>
                        <th className="table-head">Collected at</th>
                        <th className="table-head">Source</th>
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
                                <p className="max-w-[16rem] truncate font-medium text-slate-800 hover:text-brand-700" title={p.finalCaption ?? p.originalCaption}>{truncate(p.finalCaption ?? p.originalCaption, 60)}</p>
                                <p className="flex gap-3 text-xs text-slate-400">
                                  <span className="inline-flex items-center gap-1"><ImageIcon className="size-3" />{p.imageCount}</span>
                                  <span className="inline-flex items-center gap-1"><Video className="size-3" />{p.videoCount}</span>
                                </p>
                              </div>
                            </Link>
                          </td>
                          <td className="table-cell">
                            {p.captionStatus === 'PENDING' ? (
                              <TranslationRing since={p.updatedAt} chars={p.originalCaption.length} />
                            ) : (
                              <StatusBadge status={p.captionStatus} />
                            )}
                          </td>
                          <td className="table-cell"><WpStatusBadge status={p.wpStatus} link={p.wpLink} error={p.wpError} /></td>
                          <td className="table-cell text-xs tabular-nums text-slate-500" title={formatDate(p.collectedAt)}>{shortDateTime(p.collectedAt)}</td>
                          <td className="table-cell"><span className="block max-w-[10rem] truncate text-xs text-slate-600" title={p.source?.name ?? ''}>{p.source?.name ?? '—'}</span></td>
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
      {fbOpen && <FillBusinessSuiteModal open postIds={[...selected]} onClose={() => setFbOpen(false)} />}
    </>
  );
}

/** Today as YYYY-MM-DD on this computer's clock (for the date picker's limit). */
function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Short date and time for the table, e.g. 20/12 16:11 (the year only when it is not this year). */
function shortDateTime(value: string) {
  const d = new Date(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = d.getFullYear() === new Date().getFullYear() ? '' : `/${d.getFullYear()}`;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}${year} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
