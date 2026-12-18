import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, ExternalLink, FileText, RefreshCw, Save, Sparkles, X } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, EmptyState, Field, StatusBadge, useConfirm } from '@/components/ui';
import { RichTextEditor } from '@/components/editor/RichTextEditor';
import { useTranslators } from '@/hooks/useTranslators';
import { errorMessage, patch, post as apiPost } from '@/services/api';
import type { PostDetail, Translation } from '@/types';
import { TranslationWarning } from '@/components/translations/TranslationWarning';
import { toastTranslationError, toastTranslationWarning } from '@/lib/translationToasts';
import { VersionHistory } from './VersionHistory';

type Mode = 'translate' | 'rewrite' | 'summarize';

export function ArticleReview({ post }: { post: PostDetail }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  // Articles need an AI provider (title, SEO fields, slug): DeepL is not offered here
  const translators = useTranslators({ includeDeepl: false });
  const [chosenEngine, setEngine] = useState<string | null>(null);
  const engine = chosenEngine ?? translators.fallback;
  const aiReady = translators.isAvailable(engine);
  const article = post.article;
  const versions = useMemo(() => post.translations.filter((t) => t.kind === 'ARTICLE'), [post.translations]);
  const usable = versions.filter((t) => t.status !== 'FAILED');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = versions.find((t) => t.id === selectedId) ?? usable[0] ?? null;
  const [draft, setDraft] = useState({ editedTitle: '', editedText: '', seoTitle: '', metaDescription: '', slug: '' });
  const [mode, setMode] = useState<Mode>(article?.usagePermission === 'SUMMARY_ONLY' ? 'summarize' : 'translate');
  const [instructions, setInstructions] = useState('');

  useEffect(() => {
    setDraft({
      editedTitle: selected?.editedTitle ?? selected?.translatedTitle ?? '',
      editedText: selected?.editedText ?? selected?.translatedText ?? '',
      seoTitle: selected?.seoTitle ?? '',
      metaDescription: selected?.metaDescription ?? '',
      slug: selected?.slug ?? '',
    });
  }, [selected?.id, selected?.editedText, selected?.editedTitle, selected?.translatedText, selected?.translatedTitle, selected?.seoTitle, selected?.metaDescription, selected?.slug]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['post', post.id] });
    qc.invalidateQueries({ queryKey: ['translation-queue'] });
    qc.invalidateQueries({ queryKey: ['article'] });
  };

  const translate = useMutation({
    mutationFn: () => apiPost<Translation>(`/translations/article/${post.id}`, { engine, mode, instructions: instructions || null }),
    onSuccess: (t) => { toast.success(`Article translated (v${t.version})`); toastTranslationWarning(t); setSelectedId(t.id); refresh(); },
    onError: (err) => { toastTranslationError(err); refresh(); },
  });
  const save = useMutation({
    mutationFn: () => patch(`/translations/${selected!.id}`, draft),
    onSuccess: () => { toast.success('Edits saved'); refresh(); },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const approve = useMutation({
    mutationFn: async () => {
      await patch(`/translations/${selected!.id}`, draft);
      return apiPost(`/translations/${selected!.id}/approve`);
    },
    onSuccess: () => { toast.success('Finnish article approved'); refresh(); },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const reject = async () => {
    if (!(await confirm({ title: 'Reject this translation?', message: 'It stays in the history but will not be used.', confirmLabel: 'Reject', danger: true }))) return;
    try {
      await apiPost(`/translations/${selected!.id}/reject`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  if (!article) {
    return (
      <Card>
        <EmptyState icon={<FileText className="size-6" />} title="No related article" description="Add an article URL to the post (or create an article) to translate it." action={<Link to={`/posts/${post.id}`}><Button>Open post</Button></Link>} />
      </Card>
    );
  }
  if (!article.originalContent?.trim()) {
    return (
      <Card>
        <EmptyState
          icon={<FileText className="size-6" />}
          title="Original article content missing"
          description="Add the original title and content (or a permitted excerpt) in the Article Manager first. Respect the publisher's usage rights."
          action={<Link to={`/articles/${article.id}`}><Button>Open Article Manager</Button></Link>}
        />
      </Card>
    );
  }

  const editable = selected && selected.status !== 'FAILED';
  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_1fr_260px]">
      <Card>
        <CardHeader
          title="Original article"
          description={<span className="flex items-center gap-2">Usage: <StatusBadge status={article.usagePermission} /></span>}
          actions={article.originalUrl && <a href={article.originalUrl} target="_blank" rel="noopener noreferrer"><Button variant="ghost" size="sm" icon={<ExternalLink className="size-3.5" />}>Source</Button></a>}
        />
        <CardBody>
          <h2 className="mb-3 text-lg font-semibold text-slate-900">{article.originalTitle ?? 'Untitled'}</h2>
          <div className="max-h-[70vh] overflow-y-auto whitespace-pre-wrap pr-2 text-sm leading-relaxed text-slate-700">{article.originalContent}</div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title={<span className="flex items-center gap-2">Finnish article {selected && <StatusBadge status={selected.status} />}</span>} description={selected ? `Version ${selected.version} · ${selected.mode}` : 'Not translated yet'} />
        <CardBody className="space-y-4">
          <TranslationWarning text={selected?.warning} />
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <select className="field" value={engine} onChange={(e) => setEngine(e.target.value)} aria-label="Translate with">
              {translators.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}{o.available ? '' : ' - not set up'}
                </option>
              ))}
            </select>
            <select className="field" value={mode} onChange={(e) => setMode(e.target.value as Mode)} aria-label="Translation mode">
              <option value="translate" disabled={article.usagePermission === 'SUMMARY_ONLY'}>Full translation</option>
              <option value="rewrite">Editorial rewrite for Finnish readers</option>
              <option value="summarize">Finnish summary</option>
            </select>
            <Button icon={usable.length ? <RefreshCw className="size-4" /> : <Sparkles className="size-4" />} loading={translate.isPending} disabled={!aiReady || article.usagePermission === 'NOT_PERMITTED'} onClick={() => translate.mutate()}>
              {usable.length ? 'Regenerate' : 'Translate'}
            </Button>
          </div>
          <input className="field" value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Optional instructions (tone, length, focus…)" />
          {translate.isPending && <p className="text-xs text-slate-500">Translating the article — long articles can take a few minutes…</p>}

          {editable ? (
            <>
              <Field label="Finnish title" htmlFor="fi-title">
                <input id="fi-title" className="field text-base font-semibold" value={draft.editedTitle} onChange={(e) => setDraft({ ...draft, editedTitle: e.target.value })} />
              </Field>
              <RichTextEditor value={draft.editedText} onChange={(editedText) => setDraft((d) => ({ ...d, editedText }))} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={`SEO title (${draft.seoTitle.length}/60)`} htmlFor="seo">
                  <input id="seo" className="field" value={draft.seoTitle} onChange={(e) => setDraft({ ...draft, seoTitle: e.target.value })} />
                </Field>
                <Field label="Slug" htmlFor="slug">
                  <input id="slug" className="field" value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} />
                </Field>
              </div>
              <Field label={`Meta description (${draft.metaDescription.length}/155)`} htmlFor="meta">
                <textarea id="meta" className="field" rows={2} value={draft.metaDescription} onChange={(e) => setDraft({ ...draft, metaDescription: e.target.value })} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" icon={<Save className="size-4" />} loading={save.isPending} onClick={() => save.mutate()}>Save edits</Button>
                <Button variant="success" icon={<Check className="size-4" />} loading={approve.isPending} disabled={!draft.editedTitle.trim() || !draft.editedText.trim()} onClick={() => approve.mutate()}>Approve</Button>
                {selected.status !== 'REJECTED' && <Button variant="ghost" icon={<X className="size-4 text-red-500" />} onClick={reject}>Reject</Button>}
                <Link to={`/articles/${article.id}`} className="ml-auto"><Button variant="ghost">Open in Article Manager</Button></Link>
              </div>
            </>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-300 px-4 py-10 text-center text-sm text-slate-500">
              {aiReady ? 'Choose a mode and click “Translate”.' : 'Configure an AI provider, or write the Finnish article directly in the Article Manager.'}
              <div className="mt-3"><Link to={`/articles/${article.id}`}><Button variant="secondary" size="sm">Write in Article Manager</Button></Link></div>
            </div>
          )}
        </CardBody>
      </Card>

      <Card className="h-fit">
        <CardHeader title="History" description={`${versions.length} version(s)`} />
        <CardBody><VersionHistory versions={versions} selectedId={selected?.id ?? null} onSelect={(t) => setSelectedId(t.id)} /></CardBody>
      </Card>
    </div>
  );
}
