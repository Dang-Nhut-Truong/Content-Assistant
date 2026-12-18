import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, PenLine, RefreshCw, Save, Sparkles, X } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, CopyButton, StatusBadge, useConfirm } from '@/components/ui';
import { useTranslators, type CaptionEngine } from '@/hooks/useTranslators';
import { languageName } from '@/lib/format';
import { errorMessage, patch, post as apiPost } from '@/services/api';
import type { PostDetail, Translation } from '@/types';
import { TranslationWarning } from '@/components/translations/TranslationWarning';
import { toastTranslationError, toastTranslationWarning } from '@/lib/translationToasts';
import { VersionHistory } from './VersionHistory';

export function CaptionReview({ post }: { post: PostDetail }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const translators = useTranslators();
  const [chosenEngine, setEngine] = useState<CaptionEngine | null>(null);
  const engine = chosenEngine ?? translators.fallback;
  const aiReady = translators.isAvailable(engine);
  const engineLabel = translators.options.find((o) => o.value === engine)?.label ?? '';
  const versions = useMemo(() => post.translations.filter((t) => t.kind === 'CAPTION'), [post.translations]);
  const usable = versions.filter((t) => t.status !== 'FAILED');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = versions.find((t) => t.id === selectedId) ?? usable[0] ?? null;
  const [text, setText] = useState('');
  const [instructions, setInstructions] = useState('');
  const [manualMode, setManualMode] = useState(false);

  useEffect(() => {
    setText(selected?.editedText ?? selected?.translatedText ?? '');
  }, [selected?.id, selected?.editedText, selected?.translatedText]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['post', post.id] });
    qc.invalidateQueries({ queryKey: ['translation-queue'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const translate = useMutation({
    mutationFn: () => apiPost<Translation>(`/translations/caption/${post.id}`, { engine, instructions: instructions || null }),
    onSuccess: (t) => {
      toast.success(`Caption translated (v${t.version})`);
      toastTranslationWarning(t);
      if (t.translatorNotes) toast.info(`Translator notes: ${t.translatorNotes}`, { duration: 8000 });
      setSelectedId(t.id);
      refresh();
    },
    onError: (err) => {
      toastTranslationError(err);
      refresh();
    },
  });

  const writeManual = useMutation({
    mutationFn: () => apiPost<Translation>(`/translations/caption/${post.id}/manual`, { text }),
    onSuccess: (t) => {
      toast.success('Finnish caption saved');
      setManualMode(false);
      setSelectedId(t.id);
      refresh();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const save = useMutation({
    mutationFn: () => patch(`/translations/${selected!.id}`, { editedText: text }),
    onSuccess: () => { toast.success('Edits saved'); refresh(); },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const approve = useMutation({
    mutationFn: async () => {
      if (text !== (selected!.editedText ?? selected!.translatedText)) await patch(`/translations/${selected!.id}`, { editedText: text });
      return apiPost(`/translations/${selected!.id}/approve`);
    },
    onSuccess: () => { toast.success('Finnish caption approved'); refresh(); },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const reject = async () => {
    if (!(await confirm({ title: 'Reject this translation?', message: 'It stays in the history but will not be used.', confirmLabel: 'Reject', danger: true }))) return;
    try {
      await apiPost(`/translations/${selected!.id}/reject`);
      toast.success('Translation rejected');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const dirty = selected && text !== (selected.editedText ?? selected.translatedText ?? '');
  const editable = manualMode || (selected && selected.status !== 'FAILED');

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_1fr_260px]">
      <Card>
        <CardHeader title="Original" description={languageName(post.originalLanguage)} actions={<CopyButton text={post.originalCaption} />} />
        <CardBody>
          <p className="min-h-[280px] whitespace-pre-wrap text-[15px] leading-relaxed text-slate-700">{post.originalCaption}</p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title={<span className="flex items-center gap-2">Finnish (fi-FI) {selected && !manualMode && <StatusBadge status={selected.status} />}</span>}
          description={manualMode ? 'Writing manually' : selected ? `Version ${selected.version}` : 'Not translated yet'}
          actions={text && <CopyButton text={text} />}
        />
        <CardBody className="space-y-4">
          {!manualMode && <TranslationWarning text={selected?.warning} />}
          {editable || manualMode ? (
            <textarea className="field min-h-[280px] text-[15px] leading-relaxed" value={text} onChange={(e) => setText(e.target.value)} placeholder={manualMode ? 'Write the Finnish caption…' : ''} />
          ) : (
            <div className="flex min-h-[280px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 text-center text-sm text-slate-500">
              <Sparkles className="mb-2 size-6 text-slate-300" />
              Click “Translate” to create a Finnish version,
              <br />
              or write it yourself.
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label" htmlFor="engine">Translate with</label>
              <select id="engine" className="field" value={engine} onChange={(e) => setEngine(e.target.value as CaptionEngine)}>
                {translators.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}{o.available ? '' : ' - not set up'}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="instr">Instructions for the translator (optional)</label>
              <input
                id="instr"
                className="field"
                value={instructions}
                disabled={engine === 'deepl'}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder={engine === 'deepl' ? 'Not supported by DeepL' : 'e.g. shorter, more emotional, keep the hashtags…'}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {manualMode ? (
              <>
                <Button icon={<Save className="size-4" />} loading={writeManual.isPending} disabled={!text.trim()} onClick={() => writeManual.mutate()}>Save as new version</Button>
                <Button variant="ghost" onClick={() => setManualMode(false)}>Cancel</Button>
              </>
            ) : (
              <>
                <Button
                  icon={usable.length ? <RefreshCw className="size-4" /> : <Sparkles className="size-4" />}
                  loading={translate.isPending}
                  disabled={!aiReady}
                  title={aiReady ? undefined : 'This translator is not set up in backend/.env'}
                  onClick={() => translate.mutate()}
                >
                  {usable.length ? 'Regenerate' : 'Translate'}
                </Button>
                <Button variant="secondary" icon={<PenLine className="size-4" />} onClick={() => { setManualMode(true); setText(selected?.editedText ?? ''); }}>Write manually</Button>
                {selected && selected.status !== 'FAILED' && (
                  <>
                    <Button variant="secondary" icon={<Save className="size-4" />} disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save edits</Button>
                    <Button variant="success" icon={<Check className="size-4" />} disabled={!text.trim() || (selected.status === 'APPROVED' && !dirty)} loading={approve.isPending} onClick={() => approve.mutate()}>
                      {selected.status === 'APPROVED' ? 'Approve edits' : 'Approve'}
                    </Button>
                    {selected.status !== 'REJECTED' && <Button variant="ghost" icon={<X className="size-4 text-red-500" />} onClick={reject}>Reject</Button>}
                  </>
                )}
              </>
            )}
          </div>
          {translate.isPending && <p className="text-xs text-slate-500">Translating with {engineLabel} — this can take up to a minute…</p>}
        </CardBody>
      </Card>

      <Card className="h-fit">
        <CardHeader title="History" description={`${versions.length} version(s)`} />
        <CardBody>
          <VersionHistory versions={versions} selectedId={selected?.id ?? null} onSelect={(t) => { setManualMode(false); setSelectedId(t.id); }} />
        </CardBody>
      </Card>
    </div>
  );
}
