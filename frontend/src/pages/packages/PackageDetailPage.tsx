import { useParams, useNavigate, Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Download, ExternalLink, FileArchive, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, CopyButton, PageHeader, QueryState, StatusBadge, useConfirm } from '@/components/ui';
import { formatBytes, formatDate, formatDuration, htmlToText } from '@/lib/format';
import { sanitizeHtml } from '@/lib/sanitize';
import { del, errorMessage, get, post as apiPost } from '@/services/api';
import type { ContentImage, ContentPackage, GeneratedVideo, PackageStatus, WorkflowStatus } from '@/types';

interface PackageDetail extends ContentPackage {
  outdated: boolean;
  video: GeneratedVideo | null;
  post: {
    id: string;
    originalCaption: string;
    status: WorkflowStatus;
    collectedAt: string;
    notes: string | null;
    source: { id: string; name: string; url: string } | null;
    images: ContentImage[];
    article: { id: string; seoTitle: string | null; metaDescription: string | null; slug: string | null; categories: string[]; tags: string[]; attribution: string | null; sourceName: string | null; featuredImage: ContentImage | null } | null;
  };
}

export function PackageDetailPage() {
  const { id = '' } = useParams();
  const query = useQuery({ queryKey: ['package', id], queryFn: () => get<PackageDetail>(`/packages/${id}`) });
  return <QueryState query={query}>{(pkg) => <PackageView pkg={pkg} />}</QueryState>;
}

function PackageView({ pkg }: { pkg: PackageDetail }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const article = pkg.post.article;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['package', pkg.id] });
    qc.invalidateQueries({ queryKey: ['packages'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const setStatus = useMutation({
    mutationFn: (s: PackageStatus) => apiPost(`/packages/${pkg.id}/${s === 'COMPLETED' ? 'complete' : 'reopen'}`),
    onSuccess: (_d, s) => { toast.success(s === 'COMPLETED' ? 'Marked as completed — nice work!' : 'Package reopened'); refresh(); },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const rebuild = useMutation({
    mutationFn: () => apiPost(`/packages/build/${pkg.postId}`),
    onSuccess: () => { toast.success('Package refreshed with the latest approved content'); refresh(); },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const remove = async () => {
    if (!(await confirm({ title: 'Delete package?', message: 'Only the package is removed — the post, video and translations are kept.', confirmLabel: 'Delete', danger: true }))) return;
    try {
      await del(`/packages/${pkg.id}`);
      qc.invalidateQueries({ queryKey: ['packages'] });
      navigate('/packages');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const articleText = htmlToText(pkg.articleContentFi);
  const articleHtml = sanitizeHtml(pkg.articleContentFi);
  const fullArticleText = [articleText, article?.attribution].filter(Boolean).join('\n\n');

  return (
    <>
      <PageHeader
        back={{ to: '/packages', label: 'Content Packages' }}
        title={<span className="flex flex-wrap items-center gap-3">Content package <StatusBadge status={pkg.status} /></span>}
        description={`${pkg.post.source?.name ?? 'No source'} · ${pkg.completedAt ? `completed ${formatDate(pkg.completedAt)}` : `updated ${formatDate(pkg.updatedAt)}`}`}
        actions={
          <>
            <a href={`/api/packages/${pkg.id}/export`}><Button variant="secondary" icon={<FileArchive className="size-4" />}>Export ZIP</Button></a>
            {pkg.status === 'COMPLETED' ? (
              <Button variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => setStatus.mutate('READY')}>Reopen</Button>
            ) : (
              <Button variant="success" icon={<CheckCircle2 className="size-4" />} loading={setStatus.isPending} onClick={() => setStatus.mutate('COMPLETED')}>Mark as completed</Button>
            )}
            <Button variant="ghost" aria-label="Delete package" icon={<Trash2 className="size-4 text-red-500" />} onClick={remove} />
          </>
        }
      />

      {pkg.outdated && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertTriangle className="size-4" />
          <span className="flex-1">The approved caption or article changed after this package was built.</span>
          <Button size="sm" variant="secondary" icon={<RefreshCw className="size-3.5" />} loading={rebuild.isPending} onClick={() => rebuild.mutate()}>Refresh package</Button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="1. Video" description="Upload this to Facebook" />
            <CardBody className="space-y-3">
              {pkg.video?.url ? (
                <>
                  <video src={pkg.video.url} controls preload="metadata" className="max-h-[520px] w-full rounded-lg bg-black object-contain" />
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span>⏱ {formatDuration(pkg.video.durationSec)}</span>
                    {pkg.video.width && <span>{pkg.video.width}×{pkg.video.height}</span>}
                    <span>{formatBytes(pkg.video.size)}</span>
                  </div>
                  <a href={`/api/videos/${pkg.video.id}/download`} className="block"><Button className="w-full" icon={<Download className="size-4" />}>Download video</Button></a>
                </>
              ) : (
                <p className="text-sm text-red-600">The selected video is missing. <Link to={`/videos/${pkg.postId}`} className="underline">Open video workspace</Link></p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Source links" />
            <CardBody className="space-y-2">
              <LinkRow label="Original Facebook post" href={pkg.facebookPostUrl} />
              <LinkRow label="Original article" href={pkg.articleUrl} />
              <LinkRow label="Source page" href={pkg.post.source?.url ?? null} />
              <Link to={`/posts/${pkg.postId}`} className="block pt-1 text-sm text-brand-600 hover:underline">Open the collected post →</Link>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Status" />
            <CardBody className="grid grid-cols-2 gap-3 text-sm">
              <span className="text-slate-500">Caption</span><StatusBadge status={pkg.translationStatus} />
              <span className="text-slate-500">Video</span><StatusBadge status={pkg.videoStatus} />
              <span className="text-slate-500">Article</span><StatusBadge status={pkg.articleStatus} />
              <span className="text-slate-500">Completed</span><span>{formatDate(pkg.completedAt)}</span>
              <span className="text-slate-500">Last export</span><span>{formatDate(pkg.lastExportedAt)}</span>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-3">
          <Card>
            <CardHeader title="2. Finnish caption" description="Paste as the Facebook video description" actions={<CopyButton text={pkg.captionFi ?? ''} label="Copy caption" variant="primary" />} />
            <CardBody><p className="whitespace-pre-wrap text-[15px] leading-relaxed text-slate-800">{pkg.captionFi}</p></CardBody>
          </Card>

          {pkg.articleTitleFi || pkg.articleContentFi ? (
            <Card>
              <CardHeader
                title="3. Finnish article"
                description="For WordPress — link it in the first comment"
                actions={
                  <>
                    <CopyButton text={pkg.articleTitleFi ?? ''} label="Copy title" />
                    <CopyButton text={fullArticleText} html={`${articleHtml}${article?.attribution ? `<p><em>${sanitizeHtml(article.attribution)}</em></p>` : ''}`} label="Copy content" variant="primary" />
                  </>
                }
              />
              <CardBody>
                <h2 className="mb-4 text-xl font-semibold text-slate-900">{pkg.articleTitleFi}</h2>
                <div className="prose prose-slate max-w-none" dangerouslySetInnerHTML={{ __html: articleHtml }} />
                {article?.attribution && <p className="mt-4 text-sm italic text-slate-500">{article.attribution}</p>}
              </CardBody>
            </Card>
          ) : (
            <Card><CardBody><p className="text-sm text-slate-500">This package has no article.</p></CardBody></Card>
          )}

          {article && (
            <Card>
              <CardHeader title="WordPress metadata" />
              <CardBody className="space-y-3 text-sm">
                <MetaRow label="SEO title" value={article.seoTitle} />
                <MetaRow label="Meta description" value={article.metaDescription} />
                <MetaRow label="Slug" value={article.slug} />
                <MetaRow label="Categories" value={article.categories.join(', ')} />
                <MetaRow label="Tags" value={article.tags.join(', ')} />
                {article.featuredImage && (
                  <div className="flex items-center gap-3">
                    <span className="w-36 shrink-0 text-slate-500">Featured image</span>
                    <img src={article.featuredImage.url} alt="" className="size-16 rounded object-cover" />
                    <a href={article.featuredImage.url} download={article.featuredImage.originalName}><Button size="sm" variant="ghost" icon={<Download className="size-3.5" />}>Download</Button></a>
                  </div>
                )}
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function LinkRow({ label, href }: { label: string; href: string | null }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-slate-500">{label}</span>
      {href ? (
        <div className="flex items-center gap-1">
          <a href={href} target="_blank" rel="noopener noreferrer"><Button size="sm" variant="secondary" icon={<ExternalLink className="size-3.5" />}>Open</Button></a>
          <CopyButton text={href} label="" aria-label={`Copy ${label} link`} />
        </div>
      ) : (
        <span className="text-slate-400">—</span>
      )}
    </div>
  );
}

function MetaRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex items-start gap-3">
      <span className="w-36 shrink-0 text-slate-500">{label}</span>
      <span className="min-w-0 flex-1 break-words text-slate-800">{value || '—'}</span>
      {value && <CopyButton text={value} label="" aria-label={`Copy ${label}`} />}
    </div>
  );
}
