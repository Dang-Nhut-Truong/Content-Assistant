import { post } from '@/services/api';
import type { VideoRun } from '@/types';
import { VIDEO_PARALLEL_KEY } from './storageKeys';

/** How many videos Flow makes at once (each in its own window): 1 to 3, 1 by default. */
export function videoParallel(): number {
  const n = Number(localStorage.getItem(VIDEO_PARALLEL_KEY));
  return n >= 1 && n <= 3 ? n : 1;
}
export function setVideoParallel(n: number) {
  localStorage.setItem(VIDEO_PARALLEL_KEY, String(n));
}

/** Hands a video run to the "FCA Collector" Chrome extension (via its bridge on this page). */
function sendToExtension(runId: string, token: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      window.removeEventListener('message', onMessage);
      reject(new Error('The Chrome extension did not respond. Reload the extension (version 1.9.0 or newer) and this page, then try again.'));
    }, 5000);
    function onMessage(e: MessageEvent) {
      if (e.source !== window || e.data?.source !== 'fca-collector' || e.data.runId !== runId) return;
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      if (e.data.type === 'video-started') resolve();
      else reject(new Error(e.data.error || 'The extension could not start'));
    }
    window.addEventListener('message', onMessage);
    window.postMessage(
      { source: 'fca-app', type: 'start-video', run: { runId, token, apiBase: `${window.location.origin}/api`, parallel: videoParallel() } },
      window.location.origin,
    );
  });
}

/** Starts making the queued videos on Google Flow (or keeps the run already going). */
export async function startFlowRun(): Promise<'started' | 'running'> {
  const res = await post<{ run: VideoRun; token: string | null; alreadyRunning: boolean }>('/videos/auto/runs');
  if (res.alreadyRunning || !res.token) return 'running';
  try {
    await sendToExtension(res.run.id, res.token);
  } catch (err) {
    await post(`/videos/auto/runs/${res.run.id}/stop`).catch(() => undefined);
    throw err;
  }
  return 'started';
}

/** Queues a video for each post (first image, or imageId for one post), then starts the extension. */
export async function makeVideos(postIds: string[], imageId?: string | null, again = false) {
  const queued = await post<{ queued: number; skipped: { postId: string; reason: string }[] }>('/videos/auto', { postIds, imageId: imageId ?? null, again });
  const started = queued.queued > 0 ? await startFlowRun() : null;
  return { ...queued, started };
}
