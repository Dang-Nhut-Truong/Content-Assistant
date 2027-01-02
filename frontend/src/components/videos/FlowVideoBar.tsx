import { VideoParallelSelect } from './VideoParallelSelect';
import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, CircleStop, Clapperboard, Loader2, Play } from 'lucide-react';
import { Button } from '@/components/ui';
import { startFlowRun } from '@/lib/flowVideo';
import { errorMessage, get, post } from '@/services/api';
import type { FlowVideoStatus } from '@/types';

export const FLOW_STATUS_KEY = ['videos', 'auto', 'status'];

/** Status of the automatic videos on Google Flow: running, waiting to start again, or the last result. */
export function FlowVideoBar({ onlyWhenNeeded = false }: { onlyWhenNeeded?: boolean } = {}) {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: FLOW_STATUS_KEY,
    queryFn: () => get<FlowVideoStatus>('/videos/auto/status'),
    refetchInterval: (q) => (q.state.data?.run?.status === 'RUNNING' ? 4000 : 20000),
  });
  // A video was saved or failed: refresh the post list and the open post (their videos changed)
  const progress = status.data ? `${status.data.run?.id}:${status.data.run?.made}:${status.data.run?.failed}:${status.data.pending}:${status.data.generating}` : '';
  const lastProgress = useRef(progress);
  useEffect(() => {
    if (lastProgress.current && progress !== lastProgress.current) {
      qc.invalidateQueries({ queryKey: ['posts'] });
      qc.invalidateQueries({ queryKey: ['post'] });
    }
    lastProgress.current = progress;
  }, [progress, qc]);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: FLOW_STATUS_KEY });
    qc.invalidateQueries({ queryKey: ['posts'] });
  };
  const start = useMutation({
    mutationFn: startFlowRun,
    onSuccess: (r) => { toast.success(r === 'running' ? 'Already making videos' : 'Making videos on Google Flow…'); refresh(); },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const stop = useMutation({
    mutationFn: (id: string) => post(`/videos/auto/runs/${id}/stop`),
    onSuccess: () => { toast.success('Stopped'); refresh(); },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const s = status.data;
  if (!s || (!s.run && !s.pending && !s.collecting)) return null;
  const run = s.run;
  const running = run?.status === 'RUNNING';
  const waiting = s.pending + s.generating;

  if (running) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-800">
        <Loader2 className="size-4 animate-spin" />
        <span className="flex-1">
          <b>Google Flow:</b> making videos — {run.made} done{run.failed ? `, ${run.failed} failed` : ''}, {waiting} left. Keep the Flow window open.
          {run.message && <span className="block text-xs text-brand-700">Now: {run.message}</span>}
        </span>
        <Button size="sm" variant="secondary" icon={<CircleStop className="size-3.5" />} loading={stop.isPending} onClick={() => stop.mutate(run.id)}>
          Stop
        </Button>
      </div>
    );
  }

  const failed = run?.status === 'FAILED';
  // In a post page: only show it while there is something to do
  if (onlyWhenNeeded && !s.pending && !s.collecting) return null;
  const canStart = s.pending > 0 || Boolean(s.collecting);
  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm ${failed ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-slate-200 bg-white text-slate-700'}`}>
      {failed ? <AlertTriangle className="size-4 shrink-0" /> : run ? <CheckCircle2 className="size-4 shrink-0 text-emerald-600" /> : <Clapperboard className="size-4 shrink-0" />}
      <span className="flex-1">
        <b>Google Flow:</b> {run?.message ?? 'Videos are waiting to be made.'}
        {s.pending > 0 && <> {s.pending} video(s) waiting.</>}
        {!s.pending && s.collecting && <> The collection is still going: start again to make its videos.</>}
      </span>
      {canStart && <VideoParallelSelect />}
      {canStart && (
        <Button size="sm" icon={<Play className="size-3.5" />} loading={start.isPending} onClick={() => start.mutate()}>
          Start again
        </Button>
      )}
    </div>
  );
}
