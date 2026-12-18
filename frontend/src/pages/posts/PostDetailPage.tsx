import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Clapperboard, ExternalLink, FileText, ImagePlus, Languages, PackageCheck, Pencil, Trash2 } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, CopyButton, PageHeader, QueryState, StatusBadge, WorkflowBadge, useConfirm } from '@/components/ui';
import { ImageGallery } from '@/components/media/ImageGallery';
import { HistoryList } from '@/components/layout/HistoryList';
import { WorkflowSteps } from '@/components/layout/WorkflowSteps';
import { formatDate, languageName } from '@/lib/format';
import { del, errorMessage, get, post as apiPost, upload } from '@/services/api';
import type { PostDetail } from '@/types';
import { EditPostModal } from './EditPostModal';
import { BuildPackageButton } from '@/pages/packages/BuildPackageButton';

export function PostDetailPage() {
  const { id = '' } = useParams();
  const query = useQuery({ queryKey: ['post', id], queryFn: () => get<PostDetail>(`/posts/${id}`) });
  return <QueryState query={query}>{(post) => <PostDetailView post={post} />}</QueryState>;
}

function PostDetailView({ post }: { post: PostDetail }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [editOpen, setEditOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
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
        <WorkflowSteps post={post} />
        {post.lastError && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span><strong>Last error:</strong> {post.lastError} — the failed step can be retried; completed work is kept.</span>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <div className="grid gap-6 md:grid-cols-2">
              <Card>
                <CardHeader title="Original caption" actions={<CopyButton text={post.originalCaption} />} />
                <CardBody><p className="whitespace-pre-wrap text-sm text-slate-700">{post.originalCaption}</p></CardBody>
              </Card>
              <Card>
                <CardHeader
                  title={<span className="flex items-center gap-2">Finnish caption <StatusBadge status={post.captionStatus} /></span>}
                  actions={post.finalCaption && <CopyButton text={post.finalCaption} />}
                />
                <CardBody>
                  {post.finalCaption ? (
                    <p className="whitespace-pre-wrap text-sm text-slate-700">{post.finalCaption}</p>
                  ) : (
                    <p className="text-sm text-slate-500">No approved Finnish caption yet.</p>
                  )}
                  <Link to={`/translations/${post.id}`} className="mt-4 inline-block">
                    <Button size="sm" icon={<Languages className="size-3.5" />}>{post.captionStatus === 'APPROVED' ? 'Review translation' : 'Translate caption'}</Button>
                  </Link>
                </CardBody>
              </Card>
            </div>

            <Card>
              <CardHeader
                title={`Images (${post.images.length})`}
                description="AI-generated images from the original post"
                actions={
                  <>
                    <Button variant="secondary" size="sm" loading={addImages.isPending} icon={<ImagePlus className="size-3.5" />} onClick={() => fileRef.current?.click()}>Add images</Button>
                    <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; if (files.length) addImages.mutate(files); e.target.value = ''; }} />
                  </>
                }
              />
              <CardBody>
                {post.images.length === 0 ? (
                  <p className="text-sm text-slate-500">No images yet. Add the images from the Facebook post to generate videos.</p>
                ) : (
                  <ImageGallery
                    images={post.images}
                    renderActions={(img) => (
                      <button onClick={() => removeImage(img.id)} className="rounded bg-white/90 p-1 text-red-600" aria-label="Delete image">
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  />
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="History" description="Everything that happened to this post" />
              <CardBody><HistoryList items={post.history} /></CardBody>
            </Card>
          </div>

          <div className="space-y-6">
            <Card>
              <CardHeader title="Video" icon={<Clapperboard className="size-4" />} />
              <CardBody className="space-y-3">
                {post.videos.filter((v) => v.status === 'READY').slice(0, 1).map((v) => (
                  <video key={v.id} src={v.url ?? undefined} controls className="aspect-[9/16] max-h-80 w-full rounded-lg bg-black object-contain" />
                ))}
                <p className="text-sm text-slate-600">{post.videos.length} video record(s)</p>
                <Link to={`/videos/${post.id}`}><Button size="sm" variant="secondary" className="w-full">Open video workspace</Button></Link>
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Article" icon={<FileText className="size-4" />} actions={post.article && <StatusBadge status={post.article.status} />} />
              <CardBody className="space-y-3 text-sm">
                {post.article ? (
                  <>
                    <p className="font-medium text-slate-800">{post.article.finnishTitle ?? post.article.originalTitle ?? 'Untitled article'}</p>
                    {post.article.originalUrl && (
                      <a href={post.article.originalUrl} target="_blank" rel="noopener noreferrer" className="block truncate text-brand-600 hover:underline">{post.article.originalUrl}</a>
                    )}
                    <Link to={`/articles/${post.article.id}`}><Button size="sm" variant="secondary" className="w-full">Open article editor</Button></Link>
                  </>
                ) : (
                  <>
                    <p className="text-slate-500">No related article. Packages can be built without one.</p>
                    <Button size="sm" variant="secondary" className="w-full" loading={createArticle.isPending} onClick={() => createArticle.mutate()}>Add article</Button>
                  </>
                )}
              </CardBody>
            </Card>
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
            {post.notes && (
              <Card>
                <CardHeader title="Notes" />
                <CardBody><p className="whitespace-pre-wrap text-sm text-slate-600">{post.notes}</p></CardBody>
              </Card>
            )}
          </div>
        </div>
      </div>
      <EditPostModal post={post} open={editOpen} onClose={() => setEditOpen(false)} />
    </>
  );
}
