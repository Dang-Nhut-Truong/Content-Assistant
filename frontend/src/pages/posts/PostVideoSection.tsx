import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CircleStop, Clapperboard, Clock, Download, Loader2, RefreshCw, Trash2, XCircle } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, useConfirm } from '@/components/ui';
import { FlowVideoBar, FLOW_STATUS_KEY } from '@/components/videos/FlowVideoBar';
import { makeVideos, startFlowRun } from '@/lib/flowVideo';
import { del, errorMessage, post as apiPost } from '@/services/api';
import type { GeneratedVideo, PostDetail } from '@/types';

/** 5. Video made on Google Flow by the Chrome extension, from one image of the post. */
export function PostVideoSection({ post, step, onChange }: { post: PostDetail; step: React.ReactNode; onChange: () => void }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [imageId, setImageId] = useState<string | null>(post.images[0]?.id ?? null);
  const videos = [...post.videos].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const busy = videos.some((v) => v.status === 'PENDING' || v.status === 'GENERATING');

  // Follow the video while it is being made
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(onChange, 4000);
    return () => clearInterval(id);
  }, [busy, onChange]);

  const after = () => {
    onChange();
    qc.invalidateQueries({ queryKey: FLOW_STATUS_KEY });
  };
  const make = useMutation({
    mutationFn: () => makeVideos([post.id], imageId, true),
    onSuccess: (r) => {
      if (r.queued) toast.success(r.started === 'running' ? 'Queued — the extension is already making videos' : 'Making the video on Google Flow…');
      else toast.info(r.skipped[0]?.reason ?? 'No video queued');
      after();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const retry = useMutation({
    mutationFn: async (id: string) => {
      await apiPost(`/videos/${id}/retry`);
      return startFlowRun();
    },
    onSuccess: () => { toast.success('Making the video again…'); after(); },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const stop = useMutation({
    mutationFn: (id: string) => apiPost('/videos/auto/stop', { ids: [id] }),
    onSuccess: () => { toast.success('Stopped'); after(); },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const remove = async (v: GeneratedVideo) => {
    const ok = await confirm({ title: 'Delete this video?', message: 'The video file is deleted from this app (not from Google Flow).', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    try {
      await del(`/videos/${v.id}`);
      after();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const imageOf = (v: GeneratedVideo) => post.images.find((i) => i.id === v.imageId)?.url ?? null;

  return (
    <Card>
      <CardHeader
        title={<span className="flex items-center gap-2">{step} Video ({videos.filter((v) => v.status === 'READY').length})</span>}
        description="Made on Google Flow from the post's image"
        actions={
          <Button size="sm" variant="secondary" icon={<Clapperboard className="size-3.5" />} loading={make.isPending} disabled={!imageId || busy} onClick={() => make.mutate()} title={busy ? 'A video is already being made' : 'Make a video from the chosen image'}>
            Make video
          </Button>
        }
      />
      <CardBody className="space-y-4">
        <div className="empty:hidden"><FlowVideoBar onlyWhenNeeded /></div>
        {post.images.length > 1 && !busy && (
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500">From image:</span>
            {post.images.map((img, i) => (
              <button
                key={img.id}
                type="button"
                onClick={() => setImageId(img.id)}
                className={`size-9 shrink-0 overflow-hidden rounded-md border-2 ${imageId === img.id ? 'border-brand-500' : 'border-transparent opacity-60 hover:opacity-100'}`}
                aria-label={`Use image ${i + 1}`}
              >
                <img src={img.url} alt="" className="size-full object-cover" loading="lazy" />
              </button>
            ))}
          </div>
        )}
        {videos.length === 0 ? (
          <p className="text-sm text-slate-500">{post.images.length ? 'No video yet.' : 'Add an image to the post to make a video.'}</p>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {videos.map((v) => (
              <figure key={v.id} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                {v.status === 'READY' && v.url ? (
                  <video src={v.url} controls preload="metadata" className="aspect-square w-full bg-black object-contain" />
                ) : (
                  <div className="relative aspect-square w-full bg-slate-100">
                    {imageOf(v) && <img src={imageOf(v)!} alt="" className="size-full object-cover opacity-40" loading="lazy" />}
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-3 text-center text-xs">
                      {v.status === 'GENERATING' ? (
                        <><Loader2 className="size-6 animate-spin text-brand-600" /><span className="font-medium text-slate-700">Making on Flow…</span></>
                      ) : v.status === 'PENDING' ? (
                        <><Clock className="size-6 text-slate-500" /><span className="font-medium text-slate-700">Waiting…</span></>
                      ) : (
                        <>
                          <XCircle className="size-6 text-red-500" />
                          <span className="line-clamp-4 font-medium text-red-700" title={v.error ?? ''}>{shortError(v.error)}</span>
                        </>
                      )}
                    </div>
                  </div>
                )}
                <figcaption className="flex items-center gap-2 p-2">
                  {v.status === 'READY' ? (
                    <a href={`/api/videos/${v.id}/download`} className="flex-1">
                      <Button size="sm" className="w-full" icon={<Download className="size-3.5" />}>Download</Button>
                    </a>
                  ) : v.status === 'FAILED' ? (
                    <Button size="sm" variant="secondary" className="flex-1" icon={<RefreshCw className="size-3.5" />} loading={retry.isPending && retry.variables === v.id} disabled={busy} onClick={() => retry.mutate(v.id)}>
                      Retry
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" className="flex-1" icon={<CircleStop className="size-3.5" />} loading={stop.isPending && stop.variables === v.id} onClick={() => stop.mutate(v.id)}>
                      Stop
                    </Button>
                  )}
                  {v.status !== 'PENDING' && v.status !== 'GENERATING' && (
                    <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5 text-red-500" />} onClick={() => remove(v)} aria-label="Delete video" title="Delete video" />
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/** A short reason for the tile (the full text is in its tooltip). */
function shortError(error: string | null) {
  if (!error) return 'Failed';
  if (/^Flow refused/i.test(error)) return 'Flow refused this image (content policy)';
  if (/^Stopped/i.test(error)) return 'Stopped';
  if (/credits/i.test(error)) return 'Out of Flow credits';
  return error.length > 90 ? `${error.slice(0, 90)}…` : error;
}
