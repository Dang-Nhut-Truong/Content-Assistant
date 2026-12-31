import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CalendarClock, CheckCircle2, Clapperboard, Image as ImageIcon, Trash2 } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, CopyButton, PageHeader, Tabs } from '@/components/ui';
import { FacebookPagesCard } from '@/components/facebook/FacebookPagesCard';
import { commentFor, fillBusinessSuite, toLocalInput, useFacebookPages, useFacebookStatus, type FacebookPage, type FacebookScheduleRow, type Plan, type PlanRow, type PostKind } from '@/components/facebook/facebookSchedule';
import { formatDate } from '@/lib/format';
import { del, errorMessage, get, post, put } from '@/services/api';

interface Candidate {
  id: string;
  caption: string;
  wpLink: string | null;
  collectedAt: string;
  image: string | null;
  hasVideo: boolean;
  scheduled: { pageId: string; kind: PostKind }[];
}

type ScheduleItem = FacebookScheduleRow & { post: { finalCaption: string | null; originalCaption: string } };

/** Facebook scheduling: photo posts and videos, each filled into a Page's Business Suite bulk tool. */
export function FacebookSchedulePage() {
  const [kind, setKind] = useState<PostKind>('photo');
  return (
    <>
      <PageHeader title="Facebook" description="Pick posts and their times here; the extension fills Meta Business Suite's bulk tool and you press “Đăng” there." />
      <div className="mb-6">
        <Tabs
          value={kind}
          onChange={setKind}
          tabs={[
            { value: 'photo', label: <span className="flex items-center gap-1.5"><ImageIcon className="size-4" /> Photo posts</span> },
            { value: 'video', label: <span className="flex items-center gap-1.5"><Clapperboard className="size-4" /> Videos</span> },
          ]}
        />
      </div>
      <Composer key={kind} kind={kind} />
      <div className="mt-6">
        <Comments key={`c-${kind}`} kind={kind} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Schedules />
        <FacebookPagesCard />
      </div>
    </>
  );
}

/** The daily posting times of this kind (Vietnam time): one box per time; posts take them in order. */
function SlotsEditor({ kind }: { kind: PostKind }) {
  const qc = useQueryClient();
  const status = useFacebookStatus();
  const saved = (kind === 'video' ? status.data?.videoSlots : status.data?.photoSlots) ?? [];
  const [draft, setDraft] = useState<string[] | null>(null);
  const values = draft ?? saved;
  const changed = draft !== null && draft.join(',') !== saved.join(',');
  const save = useMutation({
    mutationFn: () => put('/facebook/slots', { kind, slots: values.filter(Boolean) }),
    onSuccess: () => {
      toast.success('Posting times saved');
      setDraft(null);
      void qc.invalidateQueries({ queryKey: ['facebook'] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const set = (i: number, v: string) => setDraft(values.map((x, j) => (j === i ? v : x)));

  return (
    <Card>
      <CardBody className="space-y-2 text-sm">
        <span className="label">Daily {kind === 'video' ? 'video' : 'photo'} posting times (Vietnam time) · each Page fills them in order, day after day</span>
        <div className="flex flex-wrap items-center gap-2">
          {values.map((v, i) => (
            <span key={i} className="flex items-center gap-1 rounded-lg border border-slate-300 py-0.5 pl-2 pr-1">
              <input type="time" className="text-sm outline-none" value={v} onChange={(e) => set(i, e.target.value)} />
              {values.length > 1 && (
                <button type="button" className="px-1 text-slate-400 hover:text-red-600" title="Remove" onClick={() => setDraft(values.filter((_, j) => j !== i))}>×</button>
              )}
            </span>
          ))}
          <Button size="sm" variant="secondary" onClick={() => setDraft([...values, '12:00'])}>+ Time</Button>
          {changed && (
            <>
              <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save times</Button>
              <Button size="sm" variant="secondary" onClick={() => setDraft(null)}>Undo</Button>
            </>
          )}
        </div>
      </CardBody>
    </Card>
  );
}

/**
 * One Page at a time: pick a Page, tick its posts, then the next Page and its posts, and so on.
 * Each Page's times can be changed; one click fills Business Suite for all of them (a tab per Page).
 */
function Composer({ kind }: { kind: PostKind }) {
  const qc = useQueryClient();
  const pages = useFacebookPages();
  const status = useFacebookStatus();
  const [activeId, setActiveId] = useState('');
  const [picks, setPicks] = useState<Record<string, string[]>>({});
  const [times, setTimes] = useState<Record<string, string>>({});
  const [onlyNew, setOnlyNew] = useState(true);
  const [sent, setSent] = useState<{ pageId: string; rows: PlanRow[] }[] | null>(null);

  const accounts = useMemo(() => {
    const map = new Map<string, FacebookPage[]>();
    for (const p of pages.data ?? []) map.set(p.account || 'No account', [...(map.get(p.account || 'No account') ?? []), p]);
    return [...map.entries()];
  }, [pages.data]);
  const active = pages.data?.find((p) => p.id === activeId) ?? pages.data?.[0];
  const activePicks = active ? picks[active.id] ?? [] : [];

  const candidates = useQuery({ queryKey: ['facebook', 'candidates', kind], queryFn: () => get<Candidate[]>('/facebook/candidates', { kind, take: 150 }) });
  /** Which Page (other than the active one) a post is already picked for in this batch. */
  const pickedElsewhere = (postId: string) => pages.data?.find((p) => p.id !== active?.id && picks[p.id]?.includes(postId))?.name;
  const list = useMemo(
    () => (candidates.data ?? []).filter((c) => !onlyNew || !c.scheduled.some((s) => s.pageId === active?.id && s.kind === kind)),
    [candidates.data, onlyNew, active?.id, kind],
  );

  const groups = (pages.data ?? []).map((p) => ({ page: p, postIds: picks[p.id] ?? [] })).filter((g) => g.postIds.length);
  const plans = useQueries({
    queries: groups.map((g) => ({
      queryKey: ['facebook', 'plan', g.page.id, kind, g.postIds.join(',')],
      queryFn: () => post<Plan>('/facebook/plan', { pageId: g.page.id, postIds: g.postIds, kind }),
      enabled: !sent,
    })),
  });
  const planned = plans.map((q) => q.data).filter((d): d is Plan => Boolean(d));
  const loading = plans.some((q) => q.isLoading);
  const planError = plans.find((q) => q.isError)?.error;
  const key = (pageId: string, postId: string) => `${pageId}|${postId}`;

  // New plans: suggested times for the rows the user has not changed
  const planKey = planned.map((p) => p.page.id + p.rows.map((r) => r.postId + r.at).join()).join(';');
  useEffect(() => {
    setTimes((t) => {
      const next: Record<string, string> = {};
      for (const p of planned) for (const r of p.rows) if (r.at) next[key(p.page.id, r.postId)] = t[key(p.page.id, r.postId)] ?? toLocalInput(new Date(r.at));
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planKey]);

  const readyRows = planned.flatMap((p) => p.rows.filter((r) => !r.skip).map((r) => ({ pageId: p.page.id, r })));
  const minLead = (status.data?.minLeadMinutes ?? 15) * 60_000;
  const maxLead = (status.data?.maxLeadDays ?? 29) * 86_400_000;
  const badTime = readyRows.find(({ pageId, r }) => {
    const t = new Date(times[key(pageId, r.postId)] ?? '').getTime();
    return Number.isNaN(t) || t < Date.now() + minLead || t > Date.now() + maxLead;
  });
  const withTimes = () =>
    planned
      .map((p) => ({ page: p.page, kind, rows: p.rows.filter((r) => !r.skip).map((r) => ({ ...r, at: new Date(times[key(p.page.id, r.postId)]).toISOString() })) }))
      .filter((p) => p.rows.length);

  const fill = useMutation({
    mutationFn: async () => {
      const filled = withTimes();
      await fillBusinessSuite(filled);
      return filled.map((p) => ({ pageId: p.page.id, rows: p.rows }));
    },
    onSuccess: (done) => {
      setSent(done);
      toast.success(`Business Suite opens ${done.length} tab(s), one Page after the other: check each and press “Đăng”`);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const mark = useMutation({
    mutationFn: async () => {
      let created = 0;
      for (const g of sent!) {
        const r = await post<{ created: number }>('/facebook/schedules', { pageId: g.pageId, kind, items: g.rows.map((x) => ({ postId: x.postId, scheduledAt: x.at })) });
        created += r.created;
      }
      return created;
    },
    onSuccess: (created) => {
      toast.success(`${created} post(s) noted as scheduled`);
      setSent(null);
      setPicks({});
      setTimes({});
      void qc.invalidateQueries({ queryKey: ['facebook'] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const toggle = (postId: string) => {
    if (!active) return;
    setPicks((all) => {
      const mine = all[active.id] ?? [];
      return { ...all, [active.id]: mine.includes(postId) ? mine.filter((x) => x !== postId) : [...mine, postId] };
    });
  };
  const byId = new Map((candidates.data ?? []).map((c) => [c.id, c]));
  const slots = kind === 'video' ? status.data?.videoSlots : status.data?.photoSlots;
  const accountsUsed = new Set(groups.map((g) => g.page.account || 'No account'));

  if (pages.data && !pages.data.length) {
    return <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Add your Facebook Pages first (below): name and the asset_id from the Business Suite address.</p>;
  }

  return (
    <div className="space-y-4">
      <SlotsEditor kind={kind} />
      <Card>
        <CardBody className="space-y-2 text-sm">
          <span className="label">1. Pick a Page, then tick its posts below. Then the next Page…</span>
          {accounts.map(([account, list]) => (
            <div key={account} className="flex flex-wrap items-center gap-2">
              <span className="w-28 shrink-0 text-xs font-medium text-slate-500">{account}</span>
              {list.map((p) => {
                const n = picks[p.id]?.length ?? 0;
                const on = p.id === active?.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={Boolean(sent)}
                    onClick={() => setActiveId(p.id)}
                    className={`rounded-full border px-3 py-1 text-sm ${on ? 'border-brand-600 bg-brand-600 text-white' : n ? 'border-brand-300 bg-brand-50 text-brand-700' : 'border-slate-300 text-slate-700'}`}
                  >
                    {p.name}{n ? ` · ${n}` : ''}
                  </button>
                );
              })}
            </div>
          ))}
        </CardBody>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={`Posts for ${active?.name ?? '…'}`}
            description={kind === 'video' ? 'Posts with a finished video, newest first.' : 'Posts published on WordPress, newest first.'}
            actions={
              <label className="flex items-center gap-1.5 text-sm text-slate-600">
                <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} /> Not on this Page yet
              </label>
            }
          />
          <CardBody className="text-sm">
            {candidates.isLoading ? (
              <p className="text-slate-500">Loading…</p>
            ) : !list.length ? (
              <p className="text-slate-500">No posts to show.</p>
            ) : (
              <ul className="max-h-[32rem] divide-y divide-slate-100 overflow-auto">
                {list.map((c) => {
                  const elsewhere = pickedElsewhere(c.id);
                  return (
                    <li key={c.id} className="flex items-center gap-3 py-2">
                      <input type="checkbox" checked={activePicks.includes(c.id)} disabled={Boolean(sent)} onChange={() => toggle(c.id)} />
                      {c.image && <img src={`/media/${c.image}`} alt="" className="size-11 shrink-0 rounded object-cover" />}
                      <Link to={`/posts/${c.id}`} className="min-w-0 flex-1 truncate hover:underline">{c.caption}</Link>
                      {elsewhere && <span className="shrink-0 text-xs text-brand-700">→ {elsewhere}</span>}
                      {!c.wpLink && <span className="shrink-0 text-xs text-amber-700" title="No WordPress link to comment">no link</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="2. Times" description={slots ? `Suggested daily times: ${slots.join(', ')} (Vietnam time), per Page. Change any of them.` : undefined} />
          <CardBody className="space-y-3 text-sm">
            {!groups.length ? (
              <p className="text-slate-500">No posts picked yet.</p>
            ) : loading ? (
              <p className="text-slate-500">Working out the times…</p>
            ) : planError ? (
              <p className="text-red-600">{errorMessage(planError)}</p>
            ) : (
              <>
                {planned.map((p) => (
                  <div key={p.page.id} className="space-y-1.5">
                    <p className="font-medium">{p.page.name}</p>
                    {p.rows.map((r) =>
                      r.skip ? (
                        <p key={r.postId} className="text-xs text-amber-700">Skipped: {byId.get(r.postId)?.caption.slice(0, 40)}… ({r.skip})</p>
                      ) : (
                        <div key={r.postId} className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-slate-600">{byId.get(r.postId)?.caption}</span>
                          <input
                            type="datetime-local"
                            className="rounded-lg border border-slate-300 px-2 py-1 text-sm"
                            value={times[key(p.page.id, r.postId)] ?? ''}
                            disabled={Boolean(sent)}
                            onChange={(e) => setTimes((t) => ({ ...t, [key(p.page.id, r.postId)]: e.target.value }))}
                          />
                        </div>
                      ),
                    )}
                  </div>
                ))}
                {badTime && <p className="text-xs text-red-600">Each time must be {status.data?.minLeadMinutes ?? 15} minutes to {status.data?.maxLeadDays ?? 29} days from now.</p>}
                {accountsUsed.size > 1 && <p className="text-xs text-amber-700">These Pages belong to different accounts: fill each account's Pages from its own browser profile.</p>}
              </>
            )}

            {sent ? (
              <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">
                <p className="flex items-center gap-1.5"><CheckCircle2 className="size-4" /> Business Suite is being filled, one tab per Page ({sent.length}). Check each, press <b>Đăng</b>, then:</p>
                <div className="flex gap-2">
                  <Button size="sm" loading={mark.isPending} onClick={() => mark.mutate()}>I posted them</Button>
                  <Button size="sm" variant="secondary" onClick={() => setSent(null)}>Back</Button>
                </div>
              </div>
            ) : (
              <Button icon={<CalendarClock className="size-4" />} loading={fill.isPending} disabled={!readyRows.length || Boolean(badTime) || plans.some((q) => q.isFetching)} onClick={() => fill.mutate()}>
                3. Fill Business Suite ({readyRows.length} post{readyRows.length === 1 ? '' : 's'} on {planned.filter((p) => p.rows.some((r) => !r.skip)).length} Page{planned.length === 1 ? '' : 's'})
              </Button>
            )}
            <p className="text-xs text-slate-500">Use the browser profile where the extension is installed and logged in to the Facebook account of these Pages.</p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

/** What is waiting on Facebook, and what went live (comment the link). */
function Schedules() {
  const qc = useQueryClient();
  const schedules = useQuery({ queryKey: ['facebook', 'schedules', 'all'], queryFn: () => get<ScheduleItem[]>('/facebook/schedules') });
  const remove = useMutation({
    mutationFn: (id: string) => del(`/facebook/schedules/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['facebook'] }),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const now = Date.now();
  const upcoming = (schedules.data ?? []).filter((r) => new Date(r.scheduledAt).getTime() > now);
  const live = (schedules.data ?? []).filter((r) => new Date(r.scheduledAt).getTime() <= now).reverse();
  const title = (r: ScheduleItem) => `${r.kind === 'video' ? '🎬 ' : ''}${r.post.finalCaption || r.post.originalCaption}`;

  return (
    <Card className="lg:row-span-2">
      <CardHeader title="Scheduled" description="Noted with “I posted them”. Live posts from the last 3 days: comment the WordPress link." />
      <CardBody className="space-y-4 text-sm">
        <div className="space-y-2">
          {!upcoming.length && <p className="text-slate-500">Nothing waiting.</p>}
          {upcoming.map((r) => (
            <div key={r.id} className="flex items-center gap-2">
              <span className="w-28 shrink-0 font-medium">{formatDate(r.scheduledAt)}</span>
              <span className="w-24 shrink-0 truncate text-slate-500">{r.page?.name}</span>
              <Link to={`/posts/${r.postId}`} className="min-w-0 flex-1 truncate hover:underline">{title(r)}</Link>
              <Button size="sm" variant="secondary" icon={<Trash2 className="size-3.5" />} onClick={() => remove.mutate(r.id)} title="Forget (frees the time in the app; delete it in Business Suite yourself)" />
            </div>
          ))}
        </div>
        {live.length > 0 && (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <p className="font-medium text-emerald-700">Live: add the comment</p>
            {live.map((r) => (
              <div key={r.id} className="flex items-center gap-2">
                <span className="w-28 shrink-0">{formatDate(r.scheduledAt)}</span>
                <span className="w-24 shrink-0 truncate text-slate-500">{r.page?.name}</span>
                <span className="min-w-0 flex-1 truncate">{title(r)}</span>
                {r.link && <CopyButton text={commentFor(r.link, r.kind)} label="Copy comment" />}
              </div>
            ))}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/** The comments of this tab: each scheduled post's link (photo ?utm_source=im, reel ?utm_source=re), ready to copy. */
function Comments({ kind }: { kind: PostKind }) {
  const schedules = useQuery({ queryKey: ['facebook', 'schedules', 'all'], queryFn: () => get<ScheduleItem[]>('/facebook/schedules') });
  const now = Date.now();
  const rows = (schedules.data ?? []).filter((r) => r.kind === kind && r.link);
  const live = rows.filter((r) => new Date(r.scheduledAt).getTime() <= now).reverse();
  const upcoming = rows.filter((r) => new Date(r.scheduledAt).getTime() > now);
  const tag = kind === 'video' ? '?utm_source=re' : '?utm_source=im';

  const row = (r: ScheduleItem, isLive: boolean) => {
    const text = commentFor(r.link!, kind);
    return (
      <div key={r.id} className="space-y-1 py-2">
        <div className="flex items-center gap-2">
          <span className={`w-28 shrink-0 ${isLive ? 'font-medium text-emerald-700' : 'text-slate-500'}`}>{formatDate(r.scheduledAt)}</span>
          <span className="w-28 shrink-0 truncate text-slate-500">{r.page?.name}</span>
          <Link to={`/posts/${r.postId}`} className="min-w-0 flex-1 truncate hover:underline">{r.post.finalCaption || r.post.originalCaption}</Link>
          <CopyButton text={text} label="Copy comment" />
        </div>
        <p className="break-all rounded bg-slate-50 px-2 py-1 font-mono text-xs text-slate-600 select-all">{text}</p>
      </div>
    );
  };

  return (
    <Card>
      <CardHeader
        title={kind === 'video' ? 'Comments for reels' : 'Comments for photo posts'}
        description={`The WordPress link through l.facebook.com, tagged ${tag}. Comment it once the post is live.`}
      />
      <CardBody className="text-sm">
        {schedules.isLoading ? (
          <p className="text-slate-500">Loading…</p>
        ) : !rows.length ? (
          <p className="text-slate-500">No scheduled {kind === 'video' ? 'reels' : 'photo posts'} with a WordPress link yet.</p>
        ) : (
          <div className="space-y-3">
            {live.length > 0 && (
              <div>
                <p className="font-medium text-emerald-700">Live: comment now</p>
                <div className="divide-y divide-slate-100">{live.map((r) => row(r, true))}</div>
              </div>
            )}
            {upcoming.length > 0 && (
              <div>
                <p className="font-medium text-slate-700">Waiting to go live</p>
                <div className="divide-y divide-slate-100">{upcoming.map((r) => row(r, false))}</div>
              </div>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}
