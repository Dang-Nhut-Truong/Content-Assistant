import { VideoParallelSelect } from '@/components/videos/VideoParallelSelect';
import { videoParallel } from '@/lib/flowVideo';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Clock, Download, ExternalLink, Globe, Languages, Loader2, Play, Puzzle, Clapperboard, Sparkles, Square, Trash2, XCircle } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, CopyButton, Field, useConfirm } from '@/components/ui';
import { useTranslators } from '@/hooks/useTranslators';
import { TARGET_LANGUAGES, timeAgo } from '@/lib/format';
import type { Tone } from '@/lib/status';
import { del, errorMessage, get, post } from '@/services/api';
import type { CollectJob, CollectJobStatus, Source, WordPressSite } from '@/types';
import { MAKE_VIDEOS_KEY, WP_SITE_KEY } from '@/lib/storageKeys';

const GEMINI_QUEUE_KEY = 'fca.collect.geminiQueue';
import { translateAndPublish } from '@/lib/publishInBrowser';
import { FlowVideoBar } from '@/components/videos/FlowVideoBar';

/** Suggestions for the number field; any number from 1 to MAX_COUNT can be typed. */
const COUNTS = [1, 3, 5, 10, 15, 20, 30, 40, 50, 100];
const MAX_COUNT = 500;

/** Finnish first: it is what the rest of the workflow (articles, packages) is built for. */

const STATUS: Record<CollectJobStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting for extension', tone: 'amber' },
  RUNNING: { label: 'Collecting', tone: 'blue' },
  DONE: { label: 'Done', tone: 'green' },
  FAILED: { label: 'Failed', tone: 'red' },
  CANCELLED: { label: 'Stopped', tone: 'slate' },
};

const isActive = (j: CollectJob) => j.status === 'PENDING' || j.status === 'RUNNING';

/** Detects the "FCA Collector" Chrome extension, which announces itself on this page. */
function useCollectorExtension() {
  const [version, setVersion] = useState<string | null>(() => document.documentElement.dataset.fcaCollector ?? null);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source === window && e.data?.source === 'fca-collector' && e.data.type === 'ready') setVersion(e.data.version);
    };
    window.addEventListener('message', onMessage);
    window.postMessage({ source: 'fca-app', type: 'ping' }, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  return version;
}

export function sendToExtension(job: CollectJob, token: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMessage);
      reject(new Error('The Chrome extension did not respond. Reload this page and try again.'));
    }, 5000);
    function onMessage(e: MessageEvent) {
      if (e.source !== window || e.data?.source !== 'fca-collector' || e.data.jobId !== job.id) return;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      if (e.data.type === 'started') resolve();
      else reject(new Error(e.data.error || 'The extension could not start'));
    }
    window.addEventListener('message', onMessage);
    window.postMessage(
      {
        source: 'fca-app',
        type: 'start',
        job: { jobId: job.id, token, apiBase: `${window.location.origin}/api`, pageUrl: job.pageUrl, count: job.requested, videoParallel: videoParallel() },
      },
      window.location.origin,
    );
  });
}

export function AutoCollectPanel({ initialPageUrl = '' }: { initialPageUrl?: string }) {
  const qc = useQueryClient();
  const extension = useCollectorExtension();
  const translators = useTranslators();
  // Chrome's built-in translator translates the captions and the WordPress articles of a run
  const engine = translators.engine;
  const engineReady = translators.available;
  const sources = useQuery({ queryKey: ['sources', 'all'], queryFn: () => get<Source[]>('/sources') });
  const wpSites = useQuery({ queryKey: ['wordpress', 'sites'], queryFn: () => get<WordPressSite[]>('/wordpress/sites') });
  const [publish, setPublish] = useState(true);
  const [makeVideos, setMakeVideos] = useState(() => localStorage.getItem(MAKE_VIDEOS_KEY) === '1');
  const [geminiQueue, setGeminiQueue] = useState(() => localStorage.getItem(GEMINI_QUEUE_KEY) === '1');
  const [wpSiteId, setWpSiteId] = useState(() => localStorage.getItem(WP_SITE_KEY) ?? '');
  const wpSite = wpSites.data?.find((s) => s.id === wpSiteId) ?? wpSites.data?.[0];

  const [form, setForm] = useState({ pageUrl: initialPageUrl, count: 5, targetLanguage: 'fi', requireArticle: true });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const willPublish = publish && Boolean(wpSite) && form.requireArticle;

  const jobs = useQuery({
    queryKey: ['collect-jobs'],
    queryFn: () => get<CollectJob[]>('/collector/jobs'),
    refetchInterval: (q) => (q.state.data?.some((j) => isActive(j) || j.published?.some((p) => p.wpStatus === 'PENDING' || p.wpStatus === 'QUEUED')) ? 2000 : false),
  });
  const running = jobs.data?.some(isActive) ?? false;

  // Suggest the language this account collected in last (each account has its own jobs), until one is picked
  const [langPicked, setLangPicked] = useState(false);
  const lastLanguage = jobs.data?.[0]?.targetLanguage;
  useEffect(() => {
    if (!langPicked && lastLanguage) setForm((f) => (f.targetLanguage === lastLanguage ? f : { ...f, targetLanguage: lastLanguage }));
  }, [lastLanguage, langPicked]);

  // Refresh post lists while posts arrive
  const collectedTotal = jobs.data?.reduce((n, j) => n + j.collected, 0) ?? 0;
  useEffect(() => {
    qc.invalidateQueries({ queryKey: ['posts'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  }, [collectedTotal, qc]);

  const start = useMutation({
    mutationFn: async () => {
      const { job, token } = await post<{ job: CollectJob; token: string }>('/collector/jobs', {
        ...form,
        language: 'auto',
        autoTranslate: true,
        translator: engine,
        wpSiteId: willPublish ? wpSite!.id : null,
        makeVideos,
        geminiQueue,
      });
      try {
        await sendToExtension(job, token);
      } catch (err) {
        await post(`/collector/jobs/${job.id}/cancel`).catch(() => undefined);
        throw err;
      }
      return job;
    },
    onSuccess: () => {
      toast.success('Collection started in a new Facebook tab');
      qc.invalidateQueries({ queryKey: ['collect-jobs'] });
      qc.invalidateQueries({ queryKey: ['sources'] });
    },
    onError: (err) => {
      toast.error(errorMessage(err, 'Could not start the collection'));
      qc.invalidateQueries({ queryKey: ['collect-jobs'] });
    },
  });

  const stop = useMutation({
    mutationFn: (id: string) => post(`/collector/jobs/${id}/cancel`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['collect-jobs'] }),
  });

  const confirm = useConfirm();
  const removeJob = useMutation({
    mutationFn: (id: string) => del(`/collector/jobs/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['collect-jobs'] }),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const clearAll = async () => {
    const ok = await confirm({ title: 'Clear all runs?', message: 'Finished runs are removed from this list. Collected posts are kept.', confirmLabel: 'Clear', danger: true });
    if (!ok) return;
    try {
      const r = await post<{ deleted: number }>('/collector/jobs/clear');
      toast.success(`Cleared ${r.deleted} run(s)`);
      qc.invalidateQueries({ queryKey: ['collect-jobs'] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!extension) return toast.error('Install the FCA Collector Chrome extension first');
    if (!(form.count >= 1 && form.count <= MAX_COUNT)) return toast.error(`Enter a number of posts from 1 to ${MAX_COUNT}`);
    start.mutate();
  };

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <CardHeader
            title="Collect from a Facebook Page"
            description="Paste a Page link, choose how many posts, press Start."
          />
          <CardBody>
            <form onSubmit={submit} className="space-y-4">
              <Field label="Facebook Page URL" htmlFor="a-page">
                <input
                  id="a-page"
                  className="field"
                  type="url"
                  required
                  list="a-sources"
                  value={form.pageUrl}
                  onChange={(e) => set({ pageUrl: e.target.value })}
                  placeholder="https://www.facebook.com/fabulasreais"
                />
                <datalist id="a-sources">
                  {sources.data?.map((s) => (
                    <option key={s.id} value={s.url}>{s.name}</option>
                  ))}
                </datalist>
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Number of posts" htmlFor="a-count" hint={`1 to ${MAX_COUNT}`}>
                  <input
                    id="a-count"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_COUNT}
                    step={1}
                    required
                    list="a-counts"
                    className="field"
                    value={form.count || ''}
                    onChange={(e) => set({ count: Math.min(MAX_COUNT, Math.max(0, Math.floor(Number(e.target.value) || 0))) })}
                  />
                  <datalist id="a-counts">
                    {COUNTS.map((n) => <option key={n} value={n} />)}
                  </datalist>
                </Field>
                <Field label="Translate to" htmlFor="a-lang">
                  <select id="a-lang" className="field" value={form.targetLanguage} onChange={(e) => { setLangPicked(true); set({ targetLanguage: e.target.value }); }}>
                    {TARGET_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>{l.name}</option>
                    ))}
                  </select>
                </Field>
              </div>

              <p className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-800">
                <Languages className="mt-0.5 size-4 shrink-0" />
                <span>Translated free by Chrome. First time only: click <b>Allow</b> in the &quot;Chrome translator&quot; tab.</span>
              </p>
              {!engineReady && (
                <p className="text-sm text-red-600">This browser has no built-in translator: update Chrome to version 138 or newer.</p>
              )}

              <div className="grid gap-2 text-sm text-slate-700">
                <label className="flex min-h-11 flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 transition-colors hover:border-brand-300 hover:bg-brand-50/40 cursor-pointer">
                  <input type="checkbox" className="size-4 rounded border-slate-300" checked={form.requireArticle} onChange={(e) => set({ requireArticle: e.target.checked })} />
                  <span>Only posts with a news link</span>
                </label>

                {wpSites.isLoading ? null : wpSite ? (
                  <label className="flex min-h-11 flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 transition-colors hover:border-brand-300 hover:bg-brand-50/40 cursor-pointer">
                    <input type="checkbox" className="size-4 rounded border-slate-300" checked={publish && form.requireArticle} disabled={!form.requireArticle} onChange={(e) => setPublish(e.target.checked)} />
                    <Globe className="size-4 text-slate-400" /> Publish on WordPress
                    {(wpSites.data?.length ?? 0) > 1 ? (
                      <select className="field h-7 w-auto py-0 text-xs" value={wpSite.id} onChange={(e) => { setWpSiteId(e.target.value); localStorage.setItem(WP_SITE_KEY, e.target.value); }}>
                        {wpSites.data!.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    ) : (
                      <strong>{wpSite.name}</strong>
                    )}
                    {!form.requireArticle && <span className="text-xs text-slate-400">(needs a news link)</span>}
                  </label>
                ) : (
                  <p className="flex min-h-11 flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 transition-colors hover:border-brand-300 hover:bg-brand-50/40 text-slate-500">
                    <Globe className="size-4" /> To publish, <Link className="font-medium text-brand-600 underline" to="/wordpress">connect WordPress</Link> first.
                  </p>
                )}

                <label className="flex min-h-11 flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 transition-colors hover:border-brand-300 hover:bg-brand-50/40 cursor-pointer" title="The images wait in the Image queue to be remade on Flow or Gemini; the prompt follows the language you translate to.">
                  <input
                    type="checkbox"
                    className="size-4 rounded border-slate-300"
                    checked={geminiQueue}
                    onChange={(e) => { setGeminiQueue(e.target.checked); localStorage.setItem(GEMINI_QUEUE_KEY, e.target.checked ? '1' : '0'); }}
                  />
                  <Sparkles className="size-4 text-slate-400" /> Queue the images to remake
                  {geminiQueue && <Link className="text-xs font-medium text-brand-600 underline" to="/gemini">open queue</Link>}
                </label>

                <label className="flex min-h-11 flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 transition-colors hover:border-brand-300 hover:bg-brand-50/40 cursor-pointer" title="One video per post, from its first image. Flow opens in its own window: keep it open, logged in to the account with credits.">
                  <input
                    type="checkbox"
                    className="size-4 rounded border-slate-300"
                    checked={makeVideos}
                    onChange={(e) => { setMakeVideos(e.target.checked); localStorage.setItem(MAKE_VIDEOS_KEY, e.target.checked ? '1' : '0'); }}
                  />
                  <Clapperboard className="size-4 text-slate-400" /> Also make a video on Google Flow
                  {makeVideos && <span className="text-xs text-slate-400">(keep the Flow window open)</span>}
                </label>
                {makeVideos && <VideoParallelSelect />}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" icon={<Play className="size-4" />} loading={start.isPending} disabled={!extension || running}>
                  Start collecting
                </Button>
                {running && <span className="text-sm text-slate-500">Running… keep the Facebook tab open.</span>}
              </div>
            </form>
          </CardBody>
        </Card>

        <div className="empty:hidden"><FlowVideoBar /></div>

        <Card>
          <CardHeader
            title="Recent runs"
            actions={
              jobs.data?.some((j) => !isActive(j)) && (
                <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5 text-red-500" />} onClick={clearAll}>
                  Clear all
                </Button>
              )
            }
          />
          <CardBody className="p-0">
            {!jobs.data?.length ? (
              <p className="p-5 text-sm text-slate-500">No collection runs yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {jobs.data.map((j) => (
                  <JobRow key={j.id} job={j} onStop={() => stop.mutate(j.id)} stopping={stop.isPending && stop.variables === j.id} onDelete={() => removeJob.mutate(j.id)} />
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="space-y-6">
        <ExtensionCard version={extension} />
        <Card>
          <CardHeader title="How it works" />
          <CardBody>
            <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-600">
              <li>Opens the Page&apos;s photos in your Chrome.</li>
              <li>Takes each new post: caption, image, news link.</li>
              <li>Translates it with Chrome.</li>
              <li>Publishes it on WordPress and shows the link.</li>
            </ol>
            <p className="mt-3 text-xs text-slate-400">Only reads Facebook. Never posts or comments.</p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function JobRow({ job, onStop, stopping, onDelete }: { job: CollectJob; onStop: () => void; stopping: boolean; onDelete: () => void }) {
  const meta = STATUS[job.status];
  const pct = Math.min(100, Math.round((job.collected / job.requested) * 100));
  return (
    <li className="space-y-2 px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-slate-800">{job.source?.name ?? job.pageUrl}</span>
          <Badge tone={meta.tone}>{meta.label}</Badge>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-500">
          <span>{timeAgo(job.createdAt)}</span>
          {isActive(job) ? (
            <Button size="sm" variant="secondary" icon={<Square className="size-3.5" />} loading={stopping} onClick={onStop}>
              Stop
            </Button>
          ) : (
            <>
              {job.collected > 0 && job.sourceId && (
                <Link className="font-medium text-brand-600 hover:underline" to={`/posts?sourceId=${job.sourceId}`}>
                  View posts
                </Link>
              )}
              <button type="button" onClick={onDelete} aria-label="Remove this run" title="Remove this run" className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-500">
                <Trash2 className="size-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
      <div className="flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
          <div className={`h-full rounded-full transition-all ${job.status === 'FAILED' ? 'bg-red-400' : 'bg-brand-600'}`} style={{ width: `${pct}%` }} />
        </div>
        <span className="w-16 text-right text-sm tabular-nums text-slate-600">
          {job.collected}/{job.requested}
        </span>
      </div>
      {job.message && <p className={`text-sm ${job.status === 'FAILED' ? 'text-red-600' : 'text-slate-500'}`}>{job.message}</p>}
      {job.translationIssue && <p role="alert" className="text-sm text-amber-700">⚠ {job.translationIssue}</p>}
      {job.wpSiteId && job.published.length > 0 && <PublishedList items={job.published} />}
    </li>
  );
}

function ExtensionCard({ version }: { version: string | null }) {
  return (
    <Card>
      <CardHeader title="Chrome extension" icon={<Puzzle className="size-4" />} />
      <CardBody className="space-y-3 text-sm text-slate-600">
        {version ? (
          <p className="flex items-center gap-2 text-emerald-700">
            <CheckCircle2 className="size-4" /> FCA Collector {version} is installed
          </p>
        ) : (
          <>
            <p className="flex items-center gap-2 text-amber-700">
              <AlertTriangle className="size-4" /> Extension not detected
            </p>
            <ol className="list-decimal space-y-1.5 pl-5">
              <li>Open <code className="rounded bg-slate-100 px-1">chrome://extensions</code></li>
              <li>Turn on <b>Developer mode</b> (top right)</li>
              <li>Click <b>Load unpacked</b> and choose the <code className="rounded bg-slate-100 px-1">extension</code> folder of this project</li>
              <li>Reload this page</li>
            </ol>
            <p className="flex items-center gap-1.5 text-xs text-slate-400">
              <Download className="size-3.5" /> Use the Chrome profile where you are logged in to Facebook.
            </p>
          </>
        )}
      </CardBody>
    </Card>
  );
}

/** Retries one failed article right here: translate in Chrome, then publish (no page change). */
function RetryButton({ postId }: { postId: string }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<string | null>(null);
  const retry = useMutation({
    mutationFn: () => translateAndPublish(postId, { onStatus: setStatus }),
    onSuccess: () => toast.success('Publishing started'),
    onError: (err) => toast.error(errorMessage(err)),
    onSettled: () => {
      setStatus(null);
      qc.invalidateQueries({ queryKey: ['collect-jobs'] });
    },
  });
  if (retry.isPending) {
    return (
      <span className="flex shrink-0 items-center gap-1 text-xs text-slate-500">
        <Loader2 className="size-3.5 animate-spin" /> {status ?? 'Starting…'}
      </span>
    );
  }
  return (
    <button type="button" onClick={() => retry.mutate()} className="shrink-0 text-xs font-medium text-brand-600 hover:underline">
      Retry
    </button>
  );
}

/** The articles of a run on WordPress: new link, in progress, or the reason it failed. */
function PublishedList({ items }: { items: CollectJob['published'] }) {
  const done = items.filter((p) => p.wpStatus === 'PUBLISHED').length;
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">WordPress · {done}/{items.length} published</div>
      <ul className="space-y-1.5 text-sm">
        {items.map((p) => (
          <li key={p.id} className="flex items-center gap-2">
            {p.wpStatus === 'PUBLISHED' && p.wpLink ? (
              <>
                <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                <a href={p.wpLink} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-brand-600 hover:underline">{p.wpLink}</a>
                <CopyButton text={p.wpLink} />
                <a href={p.wpLink} target="_blank" rel="noopener noreferrer" aria-label="Open"><ExternalLink className="size-4 text-slate-400 hover:text-slate-700" /></a>
              </>
            ) : p.wpStatus === 'FAILED' ? (
              <>
                <XCircle className="size-4 shrink-0 text-red-500" />
                <span className="min-w-0 flex-1 truncate text-red-600" title={p.wpError ?? ''}>{p.wpError ?? 'Failed'}</span>
                <RetryButton postId={p.id} />
              </>
            ) : p.wpStatus === 'QUEUED' ? (
              <>
                <Clock className="size-4 shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1 truncate text-slate-500">Waiting for its turn (2 posts at a time)…</span>
              </>
            ) : p.wpStatus === 'PENDING' ? (
              <>
                <Loader2 className="size-4 shrink-0 animate-spin text-brand-500" />
                <span className="min-w-0 flex-1 truncate text-slate-500">Reading, translating and publishing… {p.articleUrl ? new URL(p.articleUrl).hostname : ''}</span>
              </>
            ) : (
              <span className="text-slate-400">Not published (no article link)</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
