import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Wand2, AlertTriangle, CheckCircle2, CircleStop, Clock, Download, ExternalLink, FileText, ImagePlus, Loader2, PackageCheck, Pencil, RefreshCw, Send, Trash2 } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, CopyButton, PageHeader, QueryState, StatusBadge, WorkflowBadge, useConfirm } from '@/components/ui';
import { HistoryList } from '@/components/layout/HistoryList';
import { WorkflowSteps } from '@/components/layout/WorkflowSteps';
import { formatDate, languageName } from '@/lib/format';
import { del, errorMessage, get, post as apiPost, upload } from '@/services/api';
import type { ContentImage, PostDetail } from '@/types';
import { EditPostModal } from './EditPostModal';
import { PostCaptionSection } from './PostCaptionSection';
import { PostVideoSection } from './PostVideoSection';
import { RemakeImageModal } from './RemakeImageModal';
import { FacebookScheduleSection } from '@/components/facebook/FacebookScheduleSection';
import { commentFor, type PostKind } from '@/components/facebook/facebookSchedule';
import { BuildPackageButton } from '@/pages/packages/BuildPackageButton';
import { useTranslators } from '@/hooks/useTranslators';
import { translateAndPublish } from '@/lib/publishInBrowser';

export function PostDetailPage() {
  const { id = '' } = useParams();
  const query = useQuery({
    queryKey: ['post', id],
    queryFn: () => get<PostDetail>(`/posts/${id}`),
    // A background translation (from an automatic run) is in progress: check again until it is done
    refetchInterval: (q) => (q.state.data?.captionStatus === 'PENDING' || q.state.data?.wpStatus === 'PENDING' || q.state.data?.wpStatus === 'QUEUED' ? 3000 : false),
  });
  return <QueryState query={query}>{(post) => <PostDetailView post={post} />}</QueryState>;
}

function PostDetailView({ post }: { post: PostDetail }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [editOpen, setEditOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [remaking, setRemaking] = useState<ContentImage | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['post', post.id] });

  const addImages = useMutation({
    mutationFn: (files: File[]) => {
      const fd = new FormData();
      files.forEach((f) => fd.append('images', f));
      return upload(`/posts/${post.id}/images`, fd);
    },
    onSuccess: () => { toast.success('Images added'); refresh(); },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const createArticle = useMutation({
    mutationFn: () => apiPost<{ id: string }>('/articles', { postId: post.id }),
    onSuccess: (a) => navigate(`/articles/${a.id}`),
    onError: (err) => toast.error(errorMessage(err)),
  });

  const removeImage = async (imageId: string) => {
    if (!(await confirm({ title: 'Delete image?', message: 'The image file will be removed permanently.', confirmLabel: 'Delete', danger: true }))) return;
    try {
      await del(`/posts/${post.id}/images/${imageId}`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const removePost = async () => {
    const ok = await confirm({
      title: 'Delete this post?',
      message: 'The post, its images, videos, translations, article and package will be permanently deleted.',
      confirmLabel: 'Delete post',
      danger: true,
    });
    if (!ok) return;
    try {
      await del(`/posts/${post.id}`);
      toast.success('Post deleted');
      qc.invalidateQueries({ queryKey: ['posts'] });
      navigate('/posts');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const articleUrl = post.article?.originalUrl ?? post.articleUrl;

  return (
    <>
      <PageHeader
        back={{ to: '/posts', label: 'Collected posts' }}
        title={<span className="flex flex-wrap items-center gap-3">Post details <WorkflowBadge status={post.status} /></span>}
        description={`${post.source?.name ?? 'No source'} · collected ${formatDate(post.collectedAt, false)} · ${languageName(post.originalLanguage)}`}
        actions={
          <>
            {post.postUrl && (
              <a href={post.postUrl} target="_blank" rel="noopener noreferrer">
                <Button variant="secondary" icon={<ExternalLink className="size-4" />}>Facebook post</Button>
              </a>
            )}
            <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEditOpen(true)}>Edit</Button>
            <Button variant="ghost" icon={<Trash2 className="size-4 text-red-500" />} onClick={removePost} aria-label="Delete post" />
          </>
        }
      />

      <div className="space-y-6">
        {post.lastError && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span><strong>Last error:</strong> {post.lastError} — the failed step can be retried; completed work is kept.</span>
          </div>
        )}

        {/* 1. Caption in the chosen language */}
        <PostCaptionSection post={post} />

        <RemakeImageModal
          postId={post.id}
          image={remaking}
          fileName={remaking ? imageFileName(post, remaking, Math.max(0, post.images.findIndex((i) => i.id === remaking.id))) : ''}
          onClose={() => setRemaking(null)}
          onDone={refresh}
        />

        {/* 2. Images */}
        <Card>
          <CardHeader
            title={<span className="flex items-center gap-2"><StepNumber n={2} /> Images ({post.images.length})</span>}
            description="Click Download to save an image to your computer"
            actions={
              <>
                {post.images.length > 1 && (
                  <Button variant="secondary" size="sm" icon={<Download className="size-3.5" />} onClick={() => downloadAll(post)}>Download all</Button>
                )}
                <Button variant="secondary" size="sm" loading={addImages.isPending} icon={<ImagePlus className="size-3.5" />} onClick={() => fileRef.current?.click()}>Add images</Button>
                <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; if (files.length) addImages.mutate(files); e.target.value = ''; }} />
              </>
            }
          />
          <CardBody>
            {post.images.length === 0 ? (
              <p className="text-sm text-slate-500">No images yet.</p>
            ) : (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                {post.images.map((img, i) => (
                  <figure key={img.id} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <a href={img.url} target="_blank" rel="noopener noreferrer" title="Open full size">
                      <img src={img.url} alt={`Image ${i + 1}`} loading="lazy" className="aspect-square w-full bg-slate-100 object-cover" />
                    </a>
                    <figcaption className="flex items-center gap-2 p-2">
                      <a href={img.url} download={imageFileName(post, img, i)} className="flex-1">
                        <Button size="sm" className="w-full" icon={<Download className="size-3.5" />}>Download</Button>
                      </a>
                      <Button size="sm" variant="secondary" icon={<Wand2 className="size-3.5" />} onClick={() => setRemaking(img)} title="Remake this image on Gemini and replace it" aria-label="Remake on Gemini" />
                      <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5 text-red-500" />} onClick={() => removeImage(img.id)} aria-label="Delete image" />
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
          </CardBody>
        </Card>

        {/* 3. Video made on Google Flow */}
        <PostVideoSection post={post} step={<StepNumber n={3} />} onChange={refresh} />

        {/* 4. Facebook comment: the article link tagged for a photo post or a reel */}
        {post.wpStatus === 'PUBLISHED' && post.wpLink && (
          <CommentLinks key={hasReadyVideo(post) ? 'video' : 'photo'} link={post.wpLink} initial={hasReadyVideo(post) ? 'video' : 'photo'} />
        )}

        {/* 5. Article published on WordPress */}
        {articleUrl && <WordPressSection post={post} onChange={refresh} />}

        {/* Scheduled on the Facebook Pages through Business Suite */}
        <FacebookScheduleSection postId={post.id} />

        {/* 6. News article link */}
        <Card>
          <CardHeader
            title={<span className="flex items-center gap-2"><StepNumber n={6} /> News article</span>}
            description="The full-story link found under the Facebook post"
            actions={post.article && <StatusBadge status={post.article.status} />}
          />
          <CardBody className="space-y-3 text-sm">
            {articleUrl ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-3">
                <a href={articleUrl} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 break-all text-brand-600 hover:underline">{articleUrl}</a>
                <CopyButton text={articleUrl} />
                <a href={articleUrl} target="_blank" rel="noopener noreferrer"><Button size="sm" icon={<ExternalLink className="size-3.5" />}>Open</Button></a>
              </div>
            ) : (
              <p className="text-slate-500">No article link was found for this post. Add one with Edit.</p>
            )}
            {post.article ? (
              <Link to={`/articles/${post.article.id}`}><Button size="sm" variant="secondary" icon={<FileText className="size-3.5" />}>Open article editor</Button></Link>
            ) : (
              <Button size="sm" variant="secondary" loading={createArticle.isPending} onClick={() => createArticle.mutate()}>Add article</Button>
            )}
          </CardBody>
        </Card>

        {/* Everything else */}
        <details className="group rounded-xl border border-slate-200 bg-white">
          <summary className="cursor-pointer px-6 py-4 text-sm font-medium text-slate-600 hover:text-slate-900">More: workflow, package, history</summary>
          <div className="space-y-6 border-t border-slate-200 p-6">
            <WorkflowSteps post={post} />
            <div className="grid gap-6 md:grid-cols-2">
              <Card>
                <CardHeader title="Content package" icon={<PackageCheck className="size-4" />} actions={post.package && <StatusBadge status={post.package.status} />} />
                <CardBody>
                  {post.package ? (
                    <Link to={`/packages/${post.package.id}`}><Button size="sm" className="w-full">Open package</Button></Link>
                  ) : (
                    <BuildPackageButton postId={post.id} />
                  )}
                </CardBody>
              </Card>
            </div>
            {post.notes && (
              <Card>
                <CardHeader title="Notes" />
                <CardBody><p className="whitespace-pre-wrap text-sm text-slate-600">{post.notes}</p></CardBody>
              </Card>
            )}
            <Card>
              <CardHeader title="History" description="Everything that happened to this post" />
              <CardBody><HistoryList items={post.history} /></CardBody>
            </Card>
          </div>
        </details>
      </div>
      <EditPostModal post={post} open={editOpen} onClose={() => setEditOpen(false)} />
    </>
  );
}

function StepNumber({ n }: { n: number }) {
  return <span className="flex size-6 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">{n}</span>;
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };

/** e.g. "fabulasreais-2026-12-18-1.jpg": source, collection date and position. */
function imageFileName(post: PostDetail, img: ContentImage, index: number) {
  const source = (post.source?.name ?? 'post').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'post';
  const ext = EXT[img.mimeType] ?? img.originalName.split('.').pop() ?? 'jpg';
  return `${source}-${post.collectedAt.slice(0, 10)}-${index + 1}.${ext}`;
}

/** Saves every image; browsers may ask once to allow multiple downloads. */
function downloadAll(post: PostDetail) {
  post.images.forEach((img, i) => {
    setTimeout(() => {
      const a = document.createElement('a');
      a.href = img.url;
      a.download = imageFileName(post, img, i);
      document.body.appendChild(a);
      a.click();
      a.remove();
    }, i * 400);
  });
}

/** The translated article on WordPress: new link, progress, or the error with Retry. */
function WordPressSection({ post, onChange }: { post: PostDetail; onChange: () => void }) {
  const translators = useTranslators();
  const [progress, setProgress] = useState<string | null>(null);
  const retry = useMutation({
    mutationFn: async () => {
      // Chrome's translator: read the article, translate it here in the page, then publish the result
      try {
        return await translateAndPublish(post.id, {
          source: post.collectSettings?.language ?? post.originalLanguage,
          target: post.collectSettings?.targetLanguage ?? 'fi',
          onStatus: setProgress,
        });
      } finally {
        setProgress(null);
      }
    },
    onSuccess: () => { toast.success('Publishing started'); onChange(); },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const republish = useMutation({
    mutationFn: () => apiPost(`/wordpress/posts/${post.id}/republish`, {}),
    onSuccess: () => { toast.success('Republishing from the saved text'); onChange(); },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const askRepublish = () => {
    if (post.wpStatus === 'PUBLISHED' && !window.confirm('This makes a NEW post on WordPress with the saved text. Republish?')) return;
    republish.mutate();
  };
  const stop = useMutation({
    mutationFn: () => apiPost('/posts/stop', { ids: [post.id] }),
    onSuccess: () => { toast.success('Stopped'); onChange(); },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const stopButton = (
    <Button size="sm" variant="secondary" icon={<CircleStop className="size-3.5" />} loading={stop.isPending} onClick={() => stop.mutate()}>
      Stop
    </Button>
  );
  return (
    <Card>
      <CardHeader
        title={<span className="flex items-center gap-2"><StepNumber n={5} /> WordPress article</span>}
        description="The news article, translated and published on your WordPress site"
      />
      <CardBody className="space-y-3 text-sm">
        {post.wpStatus === 'PUBLISHED' && post.wpLink ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
            <a href={post.wpLink} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 break-all font-medium text-brand-600 hover:underline">{post.wpLink}</a>
            <CopyButton text={post.wpLink} />
            <a href={post.wpLink} target="_blank" rel="noopener noreferrer"><Button size="sm" icon={<ExternalLink className="size-3.5" />}>Open</Button></a>
          </div>
        ) : post.wpStatus === 'QUEUED' ? (
          <div className="flex flex-wrap items-center gap-3"><p className="flex flex-1 items-center gap-2 text-slate-600"><Clock className="size-4" /> Waiting for its turn: posts of a run are processed 2 at a time.</p>{stopButton}</div>
        ) : post.wpStatus === 'PENDING' ? (
          <div className="flex flex-wrap items-center gap-3"><p className="flex flex-1 items-center gap-2 text-brand-700"><Loader2 className="size-4 animate-spin" /> Reading the article, translating and publishing… this takes about a minute.</p>{stopButton}</div>
        ) : post.wpStatus === 'FAILED' && post.wpError?.startsWith('Stopped by you') ? (
          <p className="flex items-center gap-2 text-slate-600"><CircleStop className="size-4" /> Stopped. Nothing was published; Retry starts it again.</p>
        ) : post.wpStatus === 'FAILED' ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">
            <AlertTriangle className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">{post.wpError ?? 'Publishing failed'}</span>
          </div>
        ) : (
          <p className="text-slate-500">Not published on WordPress yet.</p>
        )}
        {post.wpStatus !== 'PUBLISHED' && post.wpStatus !== 'PENDING' && post.wpStatus !== 'QUEUED' && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" icon={post.wpStatus === 'FAILED' ? <RefreshCw className="size-3.5" /> : <Send className="size-3.5" />} loading={retry.isPending} disabled={!translators.available} title={translators.available ? 'Translate with Chrome\'s translator and publish' : 'Needs Chrome 138 or newer'} onClick={() => retry.mutate()}>
              {post.wpStatus === 'FAILED' ? 'Retry' : 'Translate & publish'}
            </Button>
            {progress && <span className="flex items-center gap-1.5 text-slate-500"><Loader2 className="size-3.5 animate-spin" /> {progress}</span>}
          </div>
        )}
        {post.wpSaved && post.wpStatus !== 'PENDING' && post.wpStatus !== 'QUEUED' && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-slate-500">
            <span className="min-w-0 flex-1 truncate" title={post.wpTitle ?? ''}>Saved translation: <b className="text-slate-700">{post.wpTitle}</b></span>
            <Button size="sm" variant="secondary" icon={<RefreshCw className="size-3.5" />} loading={republish.isPending} onClick={askRepublish}>
              Republish
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

const hasReadyVideo = (post: PostDetail) => post.videos.some((v) => v.status === 'READY');

/** The Facebook comment for this article, ready to copy: photo posts (?utm_source=im) or reels (?utm_source=re). Posts with a video open on Reel. */
function CommentLinks({ link, initial }: { link: string; initial: PostKind }) {
  const [kind, setKind] = useState<PostKind>(initial);
  const text = commentFor(link, kind);
  const tab = (k: PostKind, label: string) => (
    <button
      type="button"
      onClick={() => setKind(k)}
      className={`rounded-md px-3 py-1 text-sm font-medium ${kind === k ? 'bg-white text-brand-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
    >
      {label}
    </button>
  );
  return (
    <Card>
      <CardHeader
        title={<span className="flex items-center gap-2"><StepNumber n={4} /> Facebook comment</span>}
        description="The article link through l.facebook.com: ?utm_source=im for a photo post, ?utm_source=re for a reel"
        actions={
          <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
            {tab('photo', 'Photo post')}
            {tab('video', 'Reel')}
          </div>
        }
      />
      <CardBody className="text-sm">
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
          <CheckCircle2 className="size-4 shrink-0 text-emerald-600" />
          <span className="min-w-0 flex-1 select-all break-all font-medium text-brand-600">{text}</span>
          <CopyButton text={text} />
        </div>
      </CardBody>
    </Card>
  );
}
