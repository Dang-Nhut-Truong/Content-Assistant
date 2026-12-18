import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, Clapperboard, FileText, Languages, Newspaper, PackageCheck, Plus, Rss } from 'lucide-react';
import { Button, Card, CardHeader, PageHeader, QueryState, SearchInput } from '@/components/ui';
import { timeAgo } from '@/lib/format';
import { WORKFLOW_META } from '@/lib/status';
import { get } from '@/services/api';
import type { HistoryEntry, WorkflowStatus } from '@/types';

interface DashboardData {
  totals: {
    totalPosts: number;
    activeSources: number;
    pendingTranslations: number;
    pendingCaptionTranslations: number;
    pendingVideos: number;
    pendingArticles: number;
    readyPackages: number;
    completedPackages: number;
    failed: number;
    collectedToday: number;
    completedToday: number;
  };
  statusBreakdown: { status: WorkflowStatus; count: number }[];
  daily: { date: string; collected: number; completed: number }[];
  recentActivity: HistoryEntry[];
}

const BAR_COLORS: Record<string, string> = {
  slate: 'bg-slate-400', blue: 'bg-blue-500', amber: 'bg-amber-500', green: 'bg-green-500',
  emerald: 'bg-emerald-500', red: 'bg-red-500', violet: 'bg-violet-500', cyan: 'bg-cyan-500',
};

export function DashboardPage() {
  const query = useQuery({ queryKey: ['dashboard'], queryFn: () => get<DashboardData>('/dashboard'), refetchInterval: 30_000 });
  const navigate = useNavigate();

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Today's production at a glance"
        actions={
          <>
            <SearchInput value="" onChange={(v) => v && navigate(`/posts?search=${encodeURIComponent(v)}`)} placeholder="Search posts…" />
            <Link to="/posts/new">
              <Button icon={<Plus className="size-4" />}>Collect post</Button>
            </Link>
          </>
        }
      />
      <QueryState query={query} loadingLabel="Loading dashboard…">
        {(d) => (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
              <Stat to="/posts" icon={<Newspaper />} label="Collected posts" value={d.totals.totalPosts} hint={`+${d.totals.collectedToday} today`} color="text-brand-600 bg-brand-50" />
              <Stat to="/translations?filter=caption_pending" icon={<Languages />} label="Pending translations" value={d.totals.pendingTranslations} hint={`${d.totals.pendingCaptionTranslations} captions`} color="text-amber-600 bg-amber-50" />
              <Stat to="/videos" icon={<Clapperboard />} label="Pending videos" value={d.totals.pendingVideos} color="text-violet-600 bg-violet-50" />
              <Stat to="/articles" icon={<FileText />} label="Pending articles" value={d.totals.pendingArticles} color="text-cyan-600 bg-cyan-50" />
              <Stat to="/packages?status=READY" icon={<PackageCheck />} label="Packages ready" value={d.totals.readyPackages} hint="to publish" color="text-emerald-600 bg-emerald-50" />
              <Stat to="/packages?status=COMPLETED" icon={<CheckCircle2 />} label="Completed" value={d.totals.completedPackages} hint={`+${d.totals.completedToday} today`} color="text-green-600 bg-green-50" />
            </div>

            {d.totals.failed > 0 && (
              <Link to="/posts?status=FAILED" className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 hover:bg-red-100">
                <AlertTriangle className="size-5" />
                <span>
                  <strong>{d.totals.failed}</strong> post{d.totals.failed === 1 ? '' : 's'} need attention (a step failed and can be retried).
                </span>
              </Link>
            )}

            <div className="grid gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader title="Production — last 14 days" description="Posts collected vs. packages completed" />
                <DailyChart daily={d.daily} />
              </Card>
              <Card>
                <CardHeader title="Workflow status" description="Where every post currently is" />
                <div className="space-y-2.5 p-5">
                  {d.statusBreakdown.filter((s) => s.status !== 'NEW').map((s) => {
                    const meta = WORKFLOW_META[s.status];
                    const max = Math.max(1, ...d.statusBreakdown.map((x) => x.count));
                    return (
                      <Link key={s.status} to={`/posts?status=${s.status}`} className="group block">
                        <div className="mb-1 flex justify-between text-xs">
                          <span className="text-slate-600 group-hover:text-slate-900">{meta.label}</span>
                          <span className="font-medium text-slate-800">{s.count}</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-100">
                          <div className={clsx('h-full rounded-full', BAR_COLORS[meta.tone])} style={{ width: `${(s.count / max) * 100}%` }} />
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </Card>
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader title="Recent activity" actions={<Link to="/history" className="text-sm font-medium text-brand-600 hover:text-brand-700">View all</Link>} />
                {d.recentActivity.length === 0 ? (
                  <p className="px-5 py-8 text-center text-sm text-slate-500">No activity yet. Start by adding a source and collecting a post.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {d.recentActivity.map((h) => (
                      <li key={h.id} className="flex items-start gap-3 px-5 py-3">
                        <span className={clsx('mt-1.5 size-2 shrink-0 rounded-full', h.success ? 'bg-brand-500' : 'bg-red-500')} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-slate-700">
                            {h.postId ? <Link to={`/posts/${h.postId}`} className="hover:text-brand-700">{h.message ?? h.action}</Link> : h.message ?? h.action}
                          </p>
                          <p className="text-xs text-slate-400">
                            {timeAgo(h.createdAt)}
                            {h.user?.name && ` · ${h.user.name}`}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card>
                <CardHeader title="Daily workflow" />
                <ol className="space-y-3 p-5 text-sm">
                  {[
                    { to: '/sources', icon: Rss, text: `Check your ${d.totals.activeSources} active sources` },
                    { to: '/posts/new', icon: Newspaper, text: 'Collect posts, captions and images' },
                    { to: '/translations', icon: Languages, text: 'Translate & approve Finnish captions' },
                    { to: '/videos', icon: Clapperboard, text: 'Generate videos in Google Flow' },
                    { to: '/articles', icon: FileText, text: 'Translate & approve articles' },
                    { to: '/packages', icon: PackageCheck, text: 'Build packages and publish manually' },
                  ].map((s, i) => (
                    <li key={s.to}>
                      <Link to={s.to} className="flex items-center gap-3 rounded-lg p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900">
                        <span className="flex size-6 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-500">{i + 1}</span>
                        <s.icon className="size-4 text-slate-400" />
                        {s.text}
                      </Link>
                    </li>
                  ))}
                </ol>
              </Card>
            </div>
          </div>
        )}
      </QueryState>
    </>
  );
}

function Stat({ to, icon, label, value, hint, color }: { to: string; icon: React.ReactNode; label: string; value: number; hint?: string; color: string }) {
  return (
    <Link to={to} className="card group p-4 transition hover:border-brand-300 hover:shadow">
      <div className={clsx('mb-3 flex size-9 items-center justify-center rounded-lg [&>svg]:size-[18px]', color)}>{icon}</div>
      <div className="text-2xl font-semibold text-slate-900">{value}</div>
      <div className="text-sm text-slate-500">{label}</div>
      {hint && <div className="mt-1 text-xs text-slate-400">{hint}</div>}
    </Link>
  );
}

function DailyChart({ daily }: { daily: DashboardData['daily'] }) {
  const max = Math.max(1, ...daily.flatMap((d) => [d.collected, d.completed]));
  return (
    <div className="p-5">
      <div className="mb-3 flex gap-4 text-xs text-slate-500">
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-brand-500" /> Collected</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-emerald-500" /> Completed</span>
      </div>
      <div className="flex h-48 items-end gap-1.5">
        {daily.map((d) => (
          <div key={d.date} className="group relative flex h-full flex-1 flex-col justify-end">
            <div className="flex h-full items-end justify-center gap-0.5">
              <div className="w-1/2 max-w-3 rounded-t bg-brand-500" style={{ height: `${(d.collected / max) * 100}%`, minHeight: d.collected ? 3 : 0 }} />
              <div className="w-1/2 max-w-3 rounded-t bg-emerald-500" style={{ height: `${(d.completed / max) * 100}%`, minHeight: d.completed ? 3 : 0 }} />
            </div>
            <div className="pointer-events-none absolute -top-8 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded bg-slate-900 px-2 py-1 text-[11px] text-white group-hover:block">
              {d.date.slice(5)} · {d.collected} / {d.completed}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-slate-400">
        <span>{daily[0]?.date.slice(5)}</span>
        <span>Today</span>
      </div>
    </div>
  );
}
