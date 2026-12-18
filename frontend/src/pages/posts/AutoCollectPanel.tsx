import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Download, Languages, Play, Puzzle, Square } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, Field } from '@/components/ui';
import { useTranslators, type CaptionEngine } from '@/hooks/useTranslators';
import { TARGET_LANGUAGES, timeAgo } from '@/lib/format';
import type { Tone } from '@/lib/status';
import { errorMessage, get, post } from '@/services/api';
import type { CollectJob, CollectJobStatus, Source } from '@/types';

const COUNTS = [1, 3, 5, 10, 15, 20, 30, 50];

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

function sendToExtension(job: CollectJob, token: string): Promise<void> {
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
        job: { jobId: job.id, token, apiBase: `${window.location.origin}/api`, pageUrl: job.pageUrl, count: job.requested },
      },
      window.location.origin,
    );
  });
}

export function AutoCollectPanel({ initialPageUrl = '' }: { initialPageUrl?: string }) {
  const qc = useQueryClient();
  const extension = useCollectorExtension();
  const translators = useTranslators();
  const [chosenEngine, setEngine] = useState<CaptionEngine | null>(null);
  const engine = chosenEngine ?? translators.fallback;
  const engineReady = translators.isAvailable(engine);
  const sources = useQuery({ queryKey: ['sources', 'all'], queryFn: () => get<Source[]>('/sources') });

  const [form, setForm] = useState({ pageUrl: initialPageUrl, count: 5, targetLanguage: 'fi', requireArticle: true });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const jobs = useQuery({
    queryKey: ['collect-jobs'],
    queryFn: () => get<CollectJob[]>('/collector/jobs'),
    refetchInterval: (q) => (q.state.data?.some(isActive) ? 2000 : false),
  });
  const running = jobs.data?.some(isActive) ?? false;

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

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!extension) return toast.error('Install the FCA Collector Chrome extension first');
    start.mutate();
  };

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <CardHeader
            title="Collect from a Facebook Page"
            description="Paste the Page link and choose how many of its newest posts to collect. Images, caption and the article link in the comments are collected for you."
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

              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Number of posts" htmlFor="a-count" hint="The newest posts that were not collected before.">
                  <select id="a-count" className="field" value={form.count} onChange={(e) => set({ count: Number(e.target.value) })}>
                    {COUNTS.map((n) => (
                      <option key={n} value={n}>{n} {n === 1 ? 'post' : 'posts'}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Translate captions to" htmlFor="a-lang" hint="Original language is detected.">
                  <select id="a-lang" className="field" value={form.targetLanguage} onChange={(e) => set({ targetLanguage: e.target.value })}>
                    {TARGET_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>{l.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Translate with" htmlFor="a-engine" hint="Switch when one runs out of quota.">
                  <select id="a-engine" className="field" value={engine} onChange={(e) => setEngine(e.target.value as CaptionEngine)}>
                    {translators.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}{o.available ? '' : ' - not set up'}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              {translators.loaded && !engineReady && (
                <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                  <Languages className="mt-0.5 size-4 shrink-0" />
                  <span>
                    This translator is not set up yet: posts are collected, but captions are not translated. Add its key in backend/.env (see{' '}
                    <Link className="underline" to="/settings">Settings</Link>), restart the server, or choose another translator.
                  </span>
                </p>
              )}

              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" className="mt-0.5 size-4 rounded border-slate-300" checked={form.requireArticle} onChange={(e) => set({ requireArticle: e.target.checked })} />
                <span>
                  Only posts with a news article link
                  <span className="block text-slate-500">Each post's comments are checked first; posts without a link are skipped and more posts are read until the number is reached.</span>
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" icon={<Play className="size-4" />} loading={start.isPending} disabled={!extension || running}>
                  Start collecting
                </Button>
                {running && <span className="text-sm text-slate-500">A collection is running. Keep the Facebook tab open.</span>}
              </div>
            </form>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Recent runs" />
          <CardBody className="p-0">
            {!jobs.data?.length ? (
              <p className="p-5 text-sm text-slate-500">No collection runs yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {jobs.data.map((j) => (
                  <JobRow key={j.id} job={j} onStop={() => stop.mutate(j.id)} stopping={stop.isPending && stop.variables === j.id} />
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
              <li>The extension opens the Page in a new tab of your Chrome, where you are logged in to Facebook.</li>
              <li>It scrolls until it finds the number of new posts you asked for.</li>
              <li>It opens each post and reads the full caption, the images and the article link in the Page's comment.</li>
              <li>Each post is saved here and its caption is translated into the language you chose.</li>
            </ol>
            <p className="mt-3 text-xs text-slate-400">
              It only reads what Facebook already shows you, at a human pace. It never posts, likes or comments, and never sends your Facebook login anywhere.
            </p>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function JobRow({ job, onStop, stopping }: { job: CollectJob; onStop: () => void; stopping: boolean }) {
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
            job.collected > 0 &&
            job.sourceId && (
              <Link className="font-medium text-brand-600 hover:underline" to={`/posts?sourceId=${job.sourceId}`}>
                View posts
              </Link>
            )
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
