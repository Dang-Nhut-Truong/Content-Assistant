import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Bookmark, CheckCircle2, ExternalLink, Link2, Save } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, Field, PageHeader } from '@/components/ui';
import { ImageDropzone } from '@/components/media/ImageDropzone';
import { useSettings } from '@/hooks/useSettings';
import { LANGUAGES } from '@/lib/format';
import { errorMessage, get, post, upload } from '@/services/api';
import type { PostDetail, Source, UrlPreview } from '@/types';

const today = () => new Date().toISOString().slice(0, 10);

export function CollectPostPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const settings = useSettings();
  const sources = useQuery({ queryKey: ['sources', 'all'], queryFn: () => get<Source[]>('/sources') });

  const [form, setForm] = useState({
    sourceId: params.get('sourceId') ?? '',
    postUrl: params.get('url') ?? '',
    originalCaption: params.get('caption') ?? '',
    originalLanguage: 'en',
    articleUrl: '',
    collectedAt: today(),
    notes: '',
  });
  const [images, setImages] = useState<File[]>([]);
  const [preview, setPreview] = useState<UrlPreview | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const selectedSource = sources.data?.find((s) => s.id === form.sourceId);
  const activeSources = useMemo(() => (sources.data ?? []).filter((s) => s.isActive || s.id === form.sourceId), [sources.data, form.sourceId]);

  // Check the post URL (duplicates, matching source, optional official embed)
  const previewMutation = useMutation({
    mutationFn: (url: string) => post<UrlPreview>('/collector/preview', { url }),
    onSuccess: (p) => {
      setPreview(p);
      if (p.matchedSource && !form.sourceId) set({ sourceId: p.matchedSource.id });
    },
    onError: () => setPreview(null),
  });

  useEffect(() => {
    const url = form.postUrl.trim();
    if (!/^https?:\/\/\S+\.\S+/.test(url)) {
      setPreview(null);
      return;
    }
    const t = setTimeout(() => previewMutation.mutate(url), 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.postUrl]);

  const save = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      fd.append('collectionMethod', params.get('url') ? 'bookmarklet' : 'manual');
      images.forEach((img) => fd.append('images', img));
      setProgress(0);
      return upload<PostDetail>('/posts', fd, setProgress);
    },
    onSuccess: (p) => {
      toast.success('Post collected');
      qc.invalidateQueries({ queryKey: ['posts'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      navigate(`/posts/${p.id}`);
    },
    onError: (err) => toast.error(errorMessage(err, 'Could not save the post')),
    onSettled: () => setProgress(null),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (preview?.duplicateOf) return toast.error('This post has already been collected');
    save.mutate();
  };

  const bookmarklet = `javascript:(()=>{const s=String(window.getSelection()||'').trim();window.open('${window.location.origin}/posts/new?url='+encodeURIComponent(location.href)+'&caption='+encodeURIComponent(s),'_blank');})()`;

  return (
    <>
      <PageHeader title="Collect post" description="Browser-assisted collection: open the post on Facebook, then copy its content here." back={{ to: '/posts', label: 'Collected posts' }} />
      <form onSubmit={submit} className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="1. Source & post" description="Pick the Facebook Page, open it, and paste the URL of the post you want." />
            <CardBody className="space-y-4">
              <Field label="Source Facebook Page" htmlFor="c-source" hint={sources.data?.length === 0 ? <Link className="text-brand-600" to="/sources">Add a source first</Link> : undefined}>
                <div className="flex gap-2">
                  <select id="c-source" className="field" value={form.sourceId} onChange={(e) => set({ sourceId: e.target.value })}>
                    <option value="">— No source —</option>
                    {activeSources.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                  <Button variant="secondary" disabled={!selectedSource} icon={<ExternalLink className="size-4" />} onClick={() => selectedSource && window.open(selectedSource.url, '_blank', 'noopener')}>
                    Open page
                  </Button>
                </div>
              </Field>
              <Field label="Facebook post URL" htmlFor="c-url" hint="Right-click the post's timestamp on Facebook → Copy link.">
                <div className="flex gap-2">
                  <input id="c-url" className="field" type="url" value={form.postUrl} onChange={(e) => set({ postUrl: e.target.value })} placeholder="https://www.facebook.com/page/posts/…" />
                  <Button variant="secondary" disabled={!preview} icon={<ExternalLink className="size-4" />} onClick={() => preview && window.open(preview.normalizedUrl, '_blank', 'noopener')}>
                    Open post
                  </Button>
                </div>
              </Field>
              {preview && <PreviewBox preview={preview} />}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="2. Caption" description="Copy the original caption exactly as published." />
            <CardBody className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <Field label="Original language" htmlFor="c-lang">
                    <select id="c-lang" className="field" value={form.originalLanguage} onChange={(e) => set({ originalLanguage: e.target.value })}>
                      {LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>{l.name}</option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field label="Collection date" htmlFor="c-date">
                  <input id="c-date" type="date" className="field" value={form.collectedAt} onChange={(e) => set({ collectedAt: e.target.value })} />
                </Field>
              </div>
              <Field label="Original caption" required htmlFor="c-caption">
                <textarea id="c-caption" className="field font-[inherit]" rows={8} required maxLength={20000} value={form.originalCaption} onChange={(e) => set({ originalCaption: e.target.value })} placeholder="Paste the caption here…" />
                <div className="mt-1 text-right text-xs text-slate-400">{form.originalCaption.length} characters</div>
              </Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="3. AI-generated images" description="Save the images from the post and add them here (drag & drop, browse or paste)." />
            <CardBody>
              <ImageDropzone files={images} onChange={setImages} maxSizeMb={settings.data?.storage.maxImageSizeMb ?? 15} />
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="4. Related article" />
            <CardBody className="space-y-4">
              <Field label="Article URL" htmlFor="c-article" hint="Usually linked in the first comment. An article draft is created automatically.">
                <input id="c-article" className="field" type="url" value={form.articleUrl} onChange={(e) => set({ articleUrl: e.target.value })} placeholder="https://…" />
              </Field>
              <Field label="Notes" htmlFor="c-notes">
                <textarea id="c-notes" className="field" rows={4} maxLength={5000} value={form.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Anything to remember about this post…" />
              </Field>
            </CardBody>
          </Card>

          <Card className="sticky top-20">
            <CardBody className="space-y-3">
              <div className="flex justify-between text-sm text-slate-600">
                <span>Images</span>
                <span className="font-medium text-slate-900">{images.length}</span>
              </div>
              {progress !== null && (
                <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                  <div className="h-full bg-brand-600 transition-all" style={{ width: `${progress}%` }} />
                </div>
              )}
              <Button type="submit" className="w-full" loading={save.isPending} disabled={Boolean(preview?.duplicateOf)} icon={<Save className="size-4" />}>
                Save collected post
              </Button>
              {images.length === 0 && <p className="text-xs text-amber-600">Tip: add at least one image — it is needed for video generation.</p>}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Bookmarklet" icon={<Bookmark className="size-4" />} description="Faster collection from Facebook" />
            <CardBody className="space-y-3 text-sm text-slate-600">
              <p>Drag this button to your bookmarks bar. On a Facebook post, select the caption text and click the bookmark — this form opens pre-filled with the post URL and caption.</p>
              <a
                href={bookmarklet}
                onClick={(e) => {
                  e.preventDefault();
                  toast.info('Drag the button to your bookmarks bar instead of clicking it');
                }}
                className="inline-flex items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm font-medium text-brand-700"
              >
                <Link2 className="size-4" /> Collect to FCA
              </a>
              <p className="text-xs text-slate-400">It only reads the page URL and the text you selected. Images are still added by you.</p>
            </CardBody>
          </Card>
        </div>
      </form>
    </>
  );
}

function PreviewBox({ preview }: { preview: UrlPreview }) {
  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {preview.isFacebook ? <Badge tone="blue">Facebook {preview.kind}</Badge> : <Badge tone="amber">Not a Facebook URL</Badge>}
        {preview.matchedSource && <Badge tone="green">Source: {preview.matchedSource.name}</Badge>}
        {preview.authorName && <Badge>{preview.authorName}</Badge>}
      </div>
      {preview.duplicateOf ? (
        <p className="flex items-start gap-2 text-red-700">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            Already collected: <Link to={`/posts/${preview.duplicateOf.id}`} className="font-medium underline">“{preview.duplicateOf.caption}”</Link>
          </span>
        </p>
      ) : (
        <p className="flex items-center gap-2 text-emerald-700">
          <CheckCircle2 className="size-4" /> Not collected yet
        </p>
      )}
      {preview.embedHtml && (
        <iframe
          title="Facebook post preview"
          sandbox="allow-scripts allow-popups allow-same-origin"
          className="h-[480px] w-full rounded border border-slate-200 bg-white"
          srcDoc={`<!doctype html><html><body style="margin:0">${preview.embedHtml}<script async defer src="https://connect.facebook.net/en_US/sdk.js#xfbml=1&version=v21.0"></script></body></html>`}
        />
      )}
    </div>
  );
}
