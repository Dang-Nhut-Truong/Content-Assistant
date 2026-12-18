import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import clsx from 'clsx';
import { Check, Download, Eye, Globe, Languages, RotateCcw, Save, ShieldAlert, X } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, CopyButton, Field, Modal, PageHeader, QueryState, StatusBadge, useConfirm } from '@/components/ui';
import { RichTextEditor } from '@/components/editor/RichTextEditor';
import { TagInput } from '@/components/editor/TagInput';
import { htmlToText } from '@/lib/format';
import { sanitizeHtml } from '@/lib/sanitize';
import { errorMessage, get, patch, post as apiPost } from '@/services/api';
import type { ArticleDetail, UsagePermission } from '@/types';

const PERMISSIONS: { value: UsagePermission; label: string; help: string }[] = [
  { value: 'UNKNOWN', label: 'Unknown', help: 'Check the publisher’s terms before reusing the full text.' },
  { value: 'PERMITTED', label: 'Permitted', help: 'You have permission to translate and republish.' },
  { value: 'SUMMARY_ONLY', label: 'Summary only', help: 'Only a Finnish summary with attribution will be produced.' },
  { value: 'OWN_CONTENT', label: 'Own content', help: 'You own the rights to this content.' },
  { value: 'NOT_PERMITTED', label: 'Not permitted', help: 'The article cannot be translated or approved.' },
];

interface Extracted {
  url: string;
  title: string | null;
  description: string | null;
  siteName: string | null;
  content: string | null;
  wordCount: number;
}

type Form = Omit<ArticleDetail, 'post' | 'translations' | 'featuredImage' | 'id' | 'postId' | 'status' | 'approvedAt' | 'createdAt' | 'updatedAt'>;

export function ArticleEditorPage() {
  const { id = '' } = useParams();
  const query = useQuery({ queryKey: ['article', id], queryFn: () => get<ArticleDetail>(`/articles/${id}`) });
  return <QueryState query={query}>{(a) => <Editor article={a} />}</QueryState>;
}

function toForm(a: ArticleDetail): Form {
  return {
    originalUrl: a.originalUrl ?? '',
    originalTitle: a.originalTitle ?? '',
    originalContent: a.originalContent ?? '',
    sourceName: a.sourceName ?? '',
    usagePermission: a.usagePermission,
    finnishTitle: a.finnishTitle ?? '',
    finnishContent: a.finnishContent ?? '',
    seoTitle: a.seoTitle ?? '',
    metaDescription: a.metaDescription ?? '',
    slug: a.slug ?? '',
    categories: a.categories,
    tags: a.tags,
    attribution: a.attribution ?? '',
    featuredImageId: a.featuredImageId,
  };
}

function Editor({ article }: { article: ArticleDetail }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [form, setForm] = useState<Form>(() => toForm(article));
  const [saved, setSaved] = useState<Form>(() => toForm(article));
  const [preview, setPreview] = useState(false);
  const [permissionConfirmed, setPermissionConfirmed] = useState(false);
  const taxonomy = useQuery({ queryKey: ['taxonomy'], queryFn: () => get<{ categories: string[]; tags: string[] }>('/articles/taxonomy') });
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const set = (p: Partial<Form>) => setForm((f) => ({ ...f, ...p }));

  useEffect(() => {
    const f = toForm(article);
    setForm(f);
    setSaved(f);
  }, [article]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => dirty && e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['article', article.id] });
    qc.invalidateQueries({ queryKey: ['articles'] });
    qc.invalidateQueries({ queryKey: ['post', article.postId] });
  };

  const save = useMutation({
    mutationFn: () => patch<ArticleDetail>(`/articles/${article.id}`, { ...form, originalUrl: form.originalUrl || null }),
    onSuccess: () => { toast.success('Article saved'); refresh(); },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const statusAction = useMutation({
    mutationFn: async (action: 'approve' | 'reject' | 'reopen') => {
      if (dirty) await patch(`/articles/${article.id}`, { ...form, originalUrl: form.originalUrl || null });
      return apiPost(`/articles/${article.id}/${action}`);
    },
    onSuccess: (_d, action) => { toast.success(action === 'approve' ? 'Article approved' : action === 'reject' ? 'Article rejected' : 'Article reopened'); refresh(); },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const extract = useMutation({
    mutationFn: (includeContent: boolean) => apiPost<Extracted>('/articles/extract', { url: form.originalUrl, includeContent }),
    onSuccess: (r, includeContent) => {
      set({
        originalTitle: form.originalTitle || r.title || '',
        sourceName: form.sourceName || r.siteName || '',
        ...(includeContent && r.content ? { originalContent: r.content } : {}),
        attribution: form.attribution || (r.siteName ? `Lähde: ${r.siteName}` : ''),
      });
      toast.success(includeContent ? (r.content ? `Extracted ${r.wordCount} words — review and clean up the text` : 'No article text found — paste it manually') : 'Metadata loaded');
    },
    onError: (err) => toast.error(errorMessage(err, 'Could not read the page')),
  });

  const blocked = form.usagePermission === 'NOT_PERMITTED';
  const permission = PERMISSIONS.find((p) => p.value === form.usagePermission)!;

  return (
    <>
      <PageHeader
        back={{ to: '/articles', label: 'Article Manager' }}
        title={<span className="flex flex-wrap items-center gap-3">Article editor <StatusBadge status={article.status} /></span>}
        description={<>From post by {article.post.source?.name ?? 'unknown source'} · <Link to={`/posts/${article.postId}`} className="text-brand-600 hover:underline">open post</Link></>}
        actions={
          <>
            <Button variant="secondary" icon={<Eye className="size-4" />} onClick={() => setPreview(true)}>Preview</Button>
            <Button variant="secondary" icon={<Save className="size-4" />} loading={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>Save</Button>
            {article.status === 'APPROVED' ? (
              <Button variant="secondary" icon={<RotateCcw className="size-4" />} onClick={() => statusAction.mutate('reopen')}>Reopen</Button>
            ) : (
              <>
                <Button variant="ghost" icon={<X className="size-4 text-red-500" />} onClick={async () => (await confirm({ title: 'Reject article?', message: 'The article will be marked as rejected.', danger: true, confirmLabel: 'Reject' })) && statusAction.mutate('reject')}>Reject</Button>
                <Button variant="success" icon={<Check className="size-4" />} loading={statusAction.isPending} disabled={blocked} onClick={() => statusAction.mutate('approve')}>Approve</Button>
              </>
            )}
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Original article" icon={<Globe className="size-4" />} description="Source information and the original text (when permitted)" />
            <CardBody className="space-y-4">
              <Field label="Original article URL" htmlFor="a-url">
                <div className="flex gap-2">
                  <input id="a-url" type="url" className="field" value={form.originalUrl ?? ''} onChange={(e) => set({ originalUrl: e.target.value })} />
                  <Button variant="secondary" disabled={!form.originalUrl} loading={extract.isPending && extract.variables === false} onClick={() => extract.mutate(false)}>Fetch metadata</Button>
                </div>
              </Field>
              <Field label="Usage permission" htmlFor="a-perm" hint={permission.help}>
                <select id="a-perm" className={clsx('field', blocked && 'border-red-300 text-red-700')} value={form.usagePermission} onChange={(e) => set({ usagePermission: e.target.value as UsagePermission })}>
                  {PERMISSIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                </select>
              </Field>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                  <div className="space-y-2">
                    <p>Automatic text extraction reads only the public page. Use it only if you are allowed to reuse the article.</p>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" className="size-4 rounded border-amber-300" checked={permissionConfirmed} onChange={(e) => setPermissionConfirmed(e.target.checked)} />
                      I have permission to use this article&apos;s text
                    </label>
                    <Button size="sm" variant="secondary" icon={<Download className="size-3.5" />} disabled={!permissionConfirmed || !form.originalUrl || blocked} loading={extract.isPending && extract.variables === true} onClick={() => extract.mutate(true)}>
                      Extract article text
                    </Button>
                  </div>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Original title" htmlFor="a-otitle"><input id="a-otitle" className="field" value={form.originalTitle ?? ''} onChange={(e) => set({ originalTitle: e.target.value })} /></Field>
                <Field label="Publisher / site" htmlFor="a-site"><input id="a-site" className="field" value={form.sourceName ?? ''} onChange={(e) => set({ sourceName: e.target.value })} /></Field>
              </div>
              <Field label="Original content" htmlFor="a-ocontent" hint="Paste the text (or a permitted excerpt) manually if extraction is unavailable.">
                <textarea id="a-ocontent" className="field text-sm leading-relaxed" rows={16} value={form.originalContent ?? ''} onChange={(e) => set({ originalContent: e.target.value })} />
                <div className="mt-1 text-right text-xs text-slate-400">{(form.originalContent ?? '').split(/\s+/).filter(Boolean).length} words</div>
              </Field>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader
              title="Finnish article"
              icon={<Languages className="size-4" />}
              actions={
                <Link to={`/translations/${article.postId}?tab=article`}>
                  <Button size="sm" variant="secondary" icon={<Languages className="size-3.5" />} disabled={!article.originalContent}>Translate / review</Button>
                </Link>
              }
            />
            <CardBody className="space-y-4">
              {dirty && form.originalContent !== saved.originalContent && <p className="text-xs text-amber-600">Save before translating so the new original content is used.</p>}
              <Field label="Finnish title" htmlFor="a-ftitle">
                <div className="flex gap-2">
                  <input id="a-ftitle" className="field text-base font-semibold" value={form.finnishTitle ?? ''} onChange={(e) => set({ finnishTitle: e.target.value })} />
                  <CopyButton text={form.finnishTitle ?? ''} label="" aria-label="Copy title" />
                </div>
              </Field>
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="label mb-0">Finnish content</span>
                  <CopyButton text={htmlToText(form.finnishContent)} html={form.finnishContent ?? ''} label="Copy content" />
                </div>
                <RichTextEditor value={form.finnishContent ?? ''} onChange={(finnishContent) => setForm((f) => ({ ...f, finnishContent }))} />
              </div>
              <Field label="Attribution" htmlFor="a-attr" hint="Shown under the article, e.g. “Lähde: BBC News”.">
                <input id="a-attr" className="field" value={form.attribution ?? ''} onChange={(e) => set({ attribution: e.target.value })} />
              </Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="WordPress metadata" />
            <CardBody className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={`SEO title (${(form.seoTitle ?? '').length}/60)`} htmlFor="a-seo"><input id="a-seo" className="field" value={form.seoTitle ?? ''} onChange={(e) => set({ seoTitle: e.target.value })} /></Field>
                <Field label="Slug" htmlFor="a-slug"><input id="a-slug" className="field" value={form.slug ?? ''} onChange={(e) => set({ slug: e.target.value })} /></Field>
              </div>
              <Field label={`Meta description (${(form.metaDescription ?? '').length}/155)`} htmlFor="a-meta"><textarea id="a-meta" rows={2} className="field" value={form.metaDescription ?? ''} onChange={(e) => set({ metaDescription: e.target.value })} /></Field>
              <Field label="Categories" htmlFor="a-cats"><TagInput id="a-cats" value={form.categories} onChange={(categories) => set({ categories })} suggestions={taxonomy.data?.categories} placeholder="Type and press Enter" /></Field>
              <Field label="Tags" htmlFor="a-tags"><TagInput id="a-tags" value={form.tags} onChange={(tags) => set({ tags })} suggestions={taxonomy.data?.tags} placeholder="Type and press Enter" /></Field>
              <div>
                <span className="label">Featured image</span>
                {article.post.images.length === 0 ? (
                  <p className="text-sm text-slate-500">The post has no images.</p>
                ) : (
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                    {article.post.images.map((img) => (
                      <button key={img.id} type="button" onClick={() => set({ featuredImageId: form.featuredImageId === img.id ? null : img.id })}
                        className={clsx('overflow-hidden rounded-lg border-2', form.featuredImageId === img.id ? 'border-brand-500' : 'border-transparent opacity-80 hover:opacity-100')}>
                        <img src={img.url} alt="" className="aspect-square w-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </CardBody>
          </Card>
        </div>
      </div>

      {dirty && (
        <div className="fixed bottom-4 right-4 z-30 flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-lg">
          <span className="text-sm text-slate-600">Unsaved changes</span>
          <Button size="sm" variant="ghost" onClick={() => setForm(saved)}>Discard</Button>
          <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>
        </div>
      )}

      <Modal open={preview} onClose={() => setPreview(false)} size="xl" title="Article preview" description="How the article will read on WordPress">
        {(() => {
          const featured = article.post.images.find((i) => i.id === form.featuredImageId);
          return (
            <article className="prose prose-slate mx-auto max-w-none">
              {featured && <img src={featured.url} alt="" className="w-full rounded-lg" />}
              <h1>{form.finnishTitle || <span className="text-slate-400">No Finnish title</span>}</h1>
              {form.finnishContent ? <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(form.finnishContent) }} /> : <p className="text-slate-400">No Finnish content yet.</p>}
              {form.attribution && <p><em>{form.attribution}</em></p>}
              <hr />
              <p className="text-sm text-slate-500">
                SEO: {form.seoTitle || '—'} · /{form.slug || '—'} · {form.categories.join(', ') || 'no categories'} · {form.tags.map((t) => `#${t}`).join(' ')}
              </p>
            </article>
          );
        })()}
      </Modal>
    </>
  );
}
