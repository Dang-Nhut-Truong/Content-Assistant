import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Languages, PenLine, RefreshCw } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, CopyButton, ExpandableText, StatusBadge } from '@/components/ui';
import { TranslationWarning } from '@/components/translations/TranslationWarning';
import { TranslationProgress, recordSpeed } from '@/components/translations/TranslationProgress';
import { useTranslators, type CaptionEngine } from '@/hooks/useTranslators';
import { TARGET_LANGUAGES, languageName, targetLanguageName } from '@/lib/format';
import { toastTranslationError } from '@/lib/translationToasts';
import { post as apiPost } from '@/services/api';
import type { PostDetail, Translation } from '@/types';

const LANG_KEY = 'fca.captionLanguage';
const ENGINE_KEY = 'fca.captionEngine';

/** "fi-FI" and "fi" are the same language for matching versions. */
const sameLanguage = (a: string, b: string) => a.split('-')[0].toLowerCase() === b.split('-')[0].toLowerCase();

/**
 * Step 1 of a post: the caption in the chosen language. When the post has no translation in that
 * language yet it is translated automatically (once), with the language and translator picked for
 * the collection run, or the last ones used here.
 */
export function PostCaptionSection({ post }: { post: PostDetail }) {
  const qc = useQueryClient();
  const translators = useTranslators();
  const [language, setLanguage] = useState(() => post.collectSettings?.targetLanguage ?? localStorage.getItem(LANG_KEY) ?? 'fi');
  const [engine, setEngine] = useState<CaptionEngine | null>(null);
  const attempted = useRef(new Set<string>());

  // Pick the translator once the list of configured engines is known
  useEffect(() => {
    if (engine || !translators.loaded) return;
    const candidates = [post.collectSettings?.translator, localStorage.getItem(ENGINE_KEY)].filter(Boolean) as CaptionEngine[];
    setEngine(candidates.find((e) => translators.isAvailable(e)) ?? translators.fallback);
  }, [engine, translators, post.collectSettings?.translator]);

  const captions = post.translations.filter((t) => t.kind === 'CAPTION' && sameLanguage(t.targetLanguage, language));
  // Newest usable version (versions come newest first), so 'Translate again' shows its result
  const current: Translation | undefined = captions.find((t) => t.status !== 'FAILED' && t.status !== 'REJECTED');
  const lastFailed = captions[0]?.status === 'FAILED' ? captions[0] : undefined;
  const text = current ? (current.editedText ?? current.translatedText ?? '') : '';

  const translate = useMutation({
    mutationFn: (vars: { language: string; engine: CaptionEngine }) =>
      apiPost<Translation>(`/translations/caption/${post.id}`, { engine: vars.engine, targetLanguage: vars.language }),
    onSuccess: (t, vars) => {
      recordSpeed(vars.engine, post.originalCaption.length, t.durationMs);
      if (t.warning) toast.warning('Check this translation', { description: t.warning, duration: 15000 });
    },
    onError: (err) => toastTranslationError(err),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['post', post.id] });
      qc.invalidateQueries({ queryKey: ['posts'] });
    },
  });

  const run = (lang = language, eng = engine) => {
    if (!eng) return;
    localStorage.setItem(LANG_KEY, lang);
    localStorage.setItem(ENGINE_KEY, eng);
    translate.mutate({ language: lang, engine: eng });
  };

  // Automatic translation: only when this language has never been tried for the post
  const busy = translate.isPending || post.captionStatus === 'PENDING';
  useEffect(() => {
    if (!engine || !translators.isAvailable(engine) || busy || captions.length || !post.originalCaption.trim()) return;
    if (attempted.current.has(language)) return;
    attempted.current.add(language);
    run(language, engine);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, language, captions.length, busy]);

  const engineReady = engine ? translators.isAvailable(engine) : false;

  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <span className="flex size-6 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">1</span>
            Caption · {targetLanguageName(language)}
            {current && <StatusBadge status={current.status} />}
          </span>
        }
        description={current ? `Translated with ${current.provider}/${current.model} · version ${current.version}` : `Original in ${languageName(post.originalLanguage)}`}
        actions={text && <CopyButton text={text} />}
      />
      <CardBody className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div>
            <label className="label" htmlFor="cap-lang">Translate to</label>
            <select id="cap-lang" className="field" value={language} onChange={(e) => { setLanguage(e.target.value); localStorage.setItem(LANG_KEY, e.target.value); }}>
              {TARGET_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="cap-engine">Translate with</label>
            <select id="cap-engine" className="field" value={engine ?? ''} onChange={(e) => { setEngine(e.target.value as CaptionEngine); localStorage.setItem(ENGINE_KEY, e.target.value); }}>
              {translators.options.map((o) => (
                <option key={o.value} value={o.value}>{o.label}{o.available ? '' : ' - not set up'}</option>
              ))}
            </select>
          </div>
          <Button icon={current ? <RefreshCw className="size-4" /> : <Languages className="size-4" />} disabled={busy || !engineReady || !post.originalCaption.trim()} onClick={() => run()}>
            {current ? 'Translate again' : 'Translate'}
          </Button>
        </div>

        <TranslationWarning text={current?.warning} />

        {busy && (
          <TranslationProgress
            key={`${language}-${engine}-${translate.submittedAt}`}
            engine={engine ?? 'ai'}
            chars={post.originalCaption.length}
            label={`Translating to ${targetLanguageName(language)} with ${engine ? translators.labelOf(engine) : 'AI'}`}
          />
        )}
        {busy && !text ? null : text ? (
          <ExpandableText key={current?.id} text={text} lines={6} className="rounded-lg bg-slate-50 p-4 text-[15px] leading-relaxed text-slate-800" />
        ) : lastFailed ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            Translation failed: {lastFailed.error ?? 'unknown error'} Pick another engine and click Translate.
          </p>
        ) : !engineReady ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            The selected translator is not set up. Choose another one or set it up in Settings.
          </p>
        ) : null}

        <div className="space-y-1.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-slate-500">Original caption ({languageName(post.originalLanguage)})</span>
            <CopyButton text={post.originalCaption} />
          </div>
          <ExpandableText text={post.originalCaption} lines={4} className="rounded-lg border border-slate-200 p-4 leading-relaxed text-slate-600" />
        </div>

        <Link to={`/translations/${post.id}`} className="inline-flex items-center gap-1.5 text-sm text-brand-600 hover:underline">
          <PenLine className="size-3.5" /> Edit, approve or see all versions
        </Link>
      </CardBody>
    </Card>
  );
}
