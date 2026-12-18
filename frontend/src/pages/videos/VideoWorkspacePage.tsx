import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import clsx from 'clsx';
import { CheckCircle2, Download, ExternalLink, Play, Star, Trash2, Upload, XCircle } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, CopyButton, EmptyState, Field, PageHeader, QueryState, StatusBadge, WorkflowBadge, useConfirm } from '@/components/ui';
import { ImageGallery } from '@/components/media/ImageGallery';
import { VideoUploader, type VideoMeta } from '@/components/media/VideoUploader';
import { useSettings } from '@/hooks/useSettings';
import { formatBytes, formatDate, formatDuration } from '@/lib/format';
import { del, errorMessage, get, patch, post as apiPost, upload } from '@/services/api';
import type { GeneratedVideo, PostDetail, PromptTemplate } from '@/types';

export function VideoWorkspacePage() {
  const { postId = '' } = useParams();
  const query = useQuery({ queryKey: ['post', postId], queryFn: () => get<PostDetail>(`/posts/${postId}`) });
  return <QueryState query={query}>{(post) => <Workspace post={post} />}</QueryState>;
}

function Workspace({ post }: { post: PostDetail }) {
  const qc = useQueryClient();
  const settings = useSettings();
  const templates = useQuery({ queryKey: ['prompt-templates'], queryFn: () => get<PromptTemplate[]>('/prompt-templates') });
  const [imageId, setImageId] = useState<string | null>(post.images[0]?.id ?? null);
  const [templateId, setTemplateId] = useState<string>('');
  const [prompt, setPrompt] = useState('');
  const image = post.images.find((i) => i.id === imageId) ?? null;
  const flowUrl = settings.data?.googleFlowUrl ?? 'https://labs.google/fx/tools/flow';
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['post', post.id] });
    qc.invalidateQueries({ queryKey: ['video-queue'] });
  };

  // Pre-select the default template once loaded
  useEffect(() => {
    if (!templates.data || templateId) return;
    const def = templates.data.find((t) => t.isDefault) ?? templates.data[0];
    if (def) {
      setTemplateId(def.id);
      setPrompt(def.prompt);
    }
  }, [templates.data, templateId]);

  const startJob = useMutation({
    mutationFn: () => apiPost<GeneratedVideo>('/videos/jobs', { postId: post.id, imageId, templateId: templateId || null, prompt }),
    onSuccess: () => {
      toast.success('Generation started — finish it in Google Flow, then upload the video below');
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const openFlow = () => {
    window.open(flowUrl, '_blank', 'noopener');
    if (!post.videos.some((v) => v.status === 'GENERATING') && prompt.trim()) startJob.mutate();
  };

  const jobs = post.videos;
  const readyCount = jobs.filter((v) => v.status === 'READY').length;

  return (
    <>
      <PageHeader
        back={{ to: '/videos', label: 'Video Generator' }}
        title={<span className="flex flex-wrap items-center gap-3">Video workspace <WorkflowBadge status={post.status} /></span>}
        description={<>Manual-assisted Google Flow workflow · <Link to={`/posts/${post.id}`} className="text-brand-600 hover:underline">open post</Link></>}
        actions={<a href={flowUrl} target="_blank" rel="noopener noreferrer"><Button variant="secondary" icon={<ExternalLink className="size-4" />}>Google Flow</Button></a>}
      />

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <Card>
            <CardHeader title="1. Select an image" description="Click an image to select it. Download it to upload in Google Flow." />
            <CardBody>
              {post.images.length === 0 ? (
                <EmptyState title="No images" description="Add images to the post first." action={<Link to={`/posts/${post.id}`}><Button size="sm">Open post</Button></Link>} />
              ) : (
                <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
                  <ImageGallery images={post.images} selectedId={imageId} onSelect={(img) => setImageId(img.id)} columns="grid-cols-3 sm:grid-cols-3" />
                  {image && (
                    <div className="space-y-2">
                      <img src={image.url} alt="" className="w-full rounded-lg border border-slate-200 object-contain" />
                      <a href={image.url} download={image.originalName}>
                        <Button variant="secondary" size="sm" className="w-full" icon={<Download className="size-3.5" />}>Download image</Button>
                      </a>
                    </div>
                  )}
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="2. Prepare the prompt" description="Pick a template, then adjust it for this image." />
            <CardBody className="space-y-4">
              <Field label="Prompt template" htmlFor="tpl">
                <select
                  id="tpl"
                  className="field"
                  value={templateId}
                  onChange={(e) => {
                    setTemplateId(e.target.value);
                    const t = templates.data?.find((x) => x.id === e.target.value);
                    if (t) setPrompt(t.prompt);
                  }}
                >
                  <option value="">— Custom prompt —</option>
                  {templates.data?.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.category})</option>)}
                </select>
              </Field>
              <Field label="Prompt" htmlFor="prompt" hint={<Link to="/videos?view=templates" className="text-brand-600">Manage templates</Link>}>
                <textarea id="prompt" className="field font-mono text-xs leading-relaxed" rows={7} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <CopyButton text={prompt} label="Copy prompt" size="md" />
                <Button icon={<ExternalLink className="size-4" />} onClick={openFlow} disabled={!prompt.trim()}>Open Google Flow</Button>
                <Button variant="secondary" icon={<Play className="size-4" />} loading={startJob.isPending} disabled={!prompt.trim()} onClick={() => startJob.mutate()}>Record new generation</Button>
              </div>
              <ol className="list-decimal space-y-1 rounded-lg bg-slate-50 py-3 pl-8 pr-4 text-sm text-slate-600">
                <li>Copy the prompt and download the selected image.</li>
                <li>Open Google Flow, upload the image and paste the prompt.</li>
                <li>Generate the video in Flow and download the MP4.</li>
                <li>Upload the MP4 to the generation on the right and mark it complete.</li>
              </ol>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="3. Generations" description={`${jobs.length} record(s) · ${readyCount} ready`} />
            <CardBody className="space-y-4">
              {jobs.length === 0 ? (
                <p className="text-sm text-slate-500">No generations yet. Click “Open Google Flow” to start one.</p>
              ) : (
                jobs.map((v) => <VideoJob key={v.id} video={v} onChange={refresh} maxSizeMb={settings.data?.storage.maxVideoSizeMb ?? 500} />)
              )}
              <DirectUpload postId={post.id} imageId={imageId} templateId={templateId} prompt={prompt} onDone={refresh} maxSizeMb={settings.data?.storage.maxVideoSizeMb ?? 500} />
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}

function VideoJob({ video, onChange, maxSizeMb }: { video: GeneratedVideo; onChange: () => void; maxSizeMb: number }) {
  const confirm = useConfirm();
  const [progress, setProgress] = useState<number | null>(null);
  const [showUpload, setShowUpload] = useState(false);

  const uploadMut = useMutation({
    mutationFn: ({ file, meta }: { file: File; meta: VideoMeta }) => {
      const fd = new FormData();
      fd.append('video', file);
      Object.entries(meta).forEach(([k, v]) => v !== undefined && fd.append(k, String(v)));
      setProgress(0);
      return upload<GeneratedVideo>(`/videos/${video.id}/upload`, fd, setProgress);
    },
    onSuccess: () => { toast.success('Video uploaded and marked ready'); setShowUpload(false); onChange(); },
    onError: (err) => toast.error(errorMessage(err, 'Upload failed')),
    onSettled: () => setProgress(null),
  });

  const markFailed = async () => {
    const reason = window.prompt('What went wrong? (optional)') ?? undefined;
    try {
      await patch(`/videos/${video.id}`, { status: 'FAILED', error: reason || null });
      onChange();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const select = async () => {
    try {
      await apiPost(`/videos/${video.id}/select`);
      toast.success('Selected for the content package');
      onChange();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Delete this generation?', message: 'The record and its video file will be deleted.', confirmLabel: 'Delete', danger: true }))) return;
    try {
      await del(`/videos/${video.id}`);
      onChange();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className={clsx('rounded-lg border p-3', video.isSelected ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200')}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <StatusBadge status={video.status} />
          {video.isSelected && <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"><Star className="size-3 fill-current" /> In package</span>}
        </div>
        <span className="text-xs text-slate-400">{formatDate(video.createdAt)}</span>
      </div>

      {video.status === 'READY' && video.url && (
        <>
          <video src={video.url} controls preload="metadata" className="mb-2 aspect-video w-full rounded-md bg-black object-contain" />
          <div className="mb-2 grid grid-cols-3 gap-2 text-xs text-slate-500">
            <span>⏱ {formatDuration(video.durationSec)}</span>
            <span>{video.width && video.height ? `${video.width}×${video.height}` : '—'}</span>
            <span>{formatBytes(video.size)}</span>
          </div>
        </>
      )}
      {video.error && <p className="mb-2 text-xs text-red-600">{video.error}</p>}
      <details className="mb-2 text-xs text-slate-500">
        <summary className="cursor-pointer select-none">Prompt{video.template ? ` · ${video.template.name}` : ''}</summary>
        <p className="mt-1 whitespace-pre-wrap rounded bg-slate-50 p-2 font-mono">{video.prompt}</p>
      </details>

      {(video.status !== 'READY' || showUpload) && (
        <div className="mb-2">
          <VideoUploader maxSizeMb={maxSizeMb} busy={uploadMut.isPending} progress={progress} onUpload={(file, meta) => uploadMut.mutate({ file, meta })} />
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {video.status === 'READY' && (
          <>
            {!video.isSelected && <Button size="sm" variant="success" icon={<CheckCircle2 className="size-3.5" />} onClick={select}>Use in package</Button>}
            <a href={`/api/videos/${video.id}/download`}><Button size="sm" variant="secondary" icon={<Download className="size-3.5" />}>Download</Button></a>
            <Button size="sm" variant="ghost" icon={<Upload className="size-3.5" />} onClick={() => setShowUpload((s) => !s)}>Replace file</Button>
          </>
        )}
        {video.status === 'GENERATING' && <Button size="sm" variant="ghost" icon={<XCircle className="size-3.5 text-red-500" />} onClick={markFailed}>Mark failed</Button>}
        <Button size="sm" variant="ghost" aria-label="Delete" icon={<Trash2 className="size-3.5 text-red-500" />} onClick={remove} />
      </div>
    </div>
  );
}

function DirectUpload({ postId, imageId, templateId, prompt, onDone, maxSizeMb }: { postId: string; imageId: string | null; templateId: string; prompt: string; onDone: () => void; maxSizeMb: number }) {
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const fields = useMemo(() => ({ postId, imageId: imageId ?? '', templateId, prompt }), [postId, imageId, templateId, prompt]);
  const mut = useMutation({
    mutationFn: ({ file, meta }: { file: File; meta: VideoMeta }) => {
      const fd = new FormData();
      fd.append('video', file);
      Object.entries({ ...fields, ...meta }).forEach(([k, v]) => v !== undefined && v !== '' && fd.append(k, String(v)));
      setProgress(0);
      return upload<GeneratedVideo>('/videos/upload', fd, setProgress);
    },
    onSuccess: () => { toast.success('Video uploaded'); setOpen(false); onDone(); },
    onError: (err) => toast.error(errorMessage(err, 'Upload failed')),
    onSettled: () => setProgress(null),
  });
  if (!open)
    return (
      <Button variant="ghost" size="sm" icon={<Upload className="size-3.5" />} onClick={() => setOpen(true)}>
        Upload a video without a recorded generation
      </Button>
    );
  return <VideoUploader maxSizeMb={maxSizeMb} busy={mut.isPending} progress={progress} onUpload={(file, meta) => mut.mutate({ file, meta })} />;
}
