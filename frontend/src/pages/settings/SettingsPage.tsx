import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, Clapperboard, Database, Languages, Lock, Plug, XCircle } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, Field, PageHeader, QueryState } from '@/components/ui';
import { useSettings } from '@/hooks/useSettings';
import { browserTranslatorSupported, translateInBrowser } from '@/lib/browserTranslator';
import { errorMessage, get, patch, post } from '@/services/api';
import type { PromptTemplate } from '@/types';

export function SettingsPage() {
  const query = useSettings();
  const supported = browserTranslatorSupported();
  const [progress, setProgress] = useState<string | null>(null);
  // A click here also lets Chrome download its translator the first time
  const test = useMutation({
    mutationFn: async () => {
      const started = performance.now();
      const [text] = await translateInBrowser(['Buenos días, amigos. Hoy les contamos una historia increíble.'], { source: 'es', target: 'fi', onStatus: setProgress });
      return { text, ms: performance.now() - started };
    },
    onSuccess: (r) => toast.success(`Chrome translator OK (${(r.ms / 1000).toFixed(1)} s): “${r.text}”`, { duration: 8000 }),
    onError: (err) => toast.error(errorMessage(err, 'The Chrome translator did not work')),
    onSettled: () => setProgress(null),
  });

  return (
    <>
      <PageHeader title="Settings" description="Configuration status. Secrets are stored in backend/.env and never sent to the browser." />
      <QueryState query={query}>
        {(s) => (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="lg:col-span-2">
              <CardHeader
                title="Translator"
                icon={<Languages className="size-4" />}
                description="Captions and articles are translated by Chrome's built-in translator, on this computer: free, no API key, no AI service."
                actions={<Button variant="secondary" loading={test.isPending} disabled={!supported} onClick={() => test.mutate()}>Test translator</Button>}
              />
              <CardBody className="space-y-3 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <Badge tone="blue">{s.translator.label}</Badge>
                  {supported ? (
                    <Badge tone="green"><CheckCircle2 className="size-3" /> Available in this browser</Badge>
                  ) : (
                    <Badge tone="red"><XCircle className="size-3" /> Not available: update Chrome to version 138 or newer</Badge>
                  )}
                  {progress && <span className="text-slate-500">{progress}</span>}
                </div>
                <ul className="list-disc space-y-1 pl-5 text-slate-600">
                  <li>Collection runs: the FCA Collector extension (1.7.0+) translates each post in a "Chrome translator" tab, then the article is published on WordPress.</li>
                  <li>The first time a language is used, Chrome downloads it after one click (the button in that tab, or <b>Test translator</b> here).</li>
                  <li>Chrome translates word for word more than an AI would: read the articles before relying on them.</li>
                </ul>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="System" icon={<Database className="size-4" />} />
              <CardBody className="space-y-2 text-sm">
                <Row label="Database">{s.database === 'connected' ? <Badge tone="green">Connected</Badge> : <Badge tone="red">Unreachable</Badge>}</Row>
                <Row label="Environment"><Badge>{s.environment}</Badge></Row>
                <Row label="Max image size">{s.storage.maxImageSizeMb} MB</Row>
                <Row label="Max video size">{s.storage.maxVideoSizeMb} MB</Row>
                <Row label="Google Flow URL"><a href={s.googleFlowUrl} target="_blank" rel="noopener noreferrer" className="text-brand-600 hover:underline">{s.googleFlowUrl}</a></Row>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Collector integrations" icon={<Plug className="size-4" />} description="Authorised ways of collecting posts" />
              <CardBody className="space-y-3">
                {s.collectorIntegrations.map((i) => (
                  <div key={i.id} className="flex items-start justify-between gap-3 text-sm">
                    <div>
                      <p className="font-medium text-slate-800">{i.name}</p>
                      <p className="text-xs text-slate-500">{i.description}</p>
                    </div>
                    {i.available ? <Badge tone="green">Active</Badge> : <Badge>Not configured</Badge>}
                  </div>
                ))}
              </CardBody>
            </Card>

            <VideoPrompt />

            <ChangePassword />
          </div>
        )}
      </QueryState>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 py-1.5 last:border-0">
      <span className="text-slate-500">{label}</span>
      <span className="text-right">{children}</span>
    </div>
  );
}

function ChangePassword() {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const mut = useMutation({
    mutationFn: () => post('/auth/change-password', { currentPassword: form.currentPassword, newPassword: form.newPassword }),
    onSuccess: () => { toast.success('Password changed'); setForm({ currentPassword: '', newPassword: '', confirm: '' }); },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (form.newPassword !== form.confirm) return toast.error('The new passwords do not match');
    mut.mutate();
  };
  return (
    <Card>
      <CardHeader title="Change password" icon={<Lock className="size-4" />} />
      <CardBody>
        <form onSubmit={submit} className="space-y-3">
          <Field label="Current password" htmlFor="pw-cur"><input id="pw-cur" type="password" autoComplete="current-password" required className="field" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} /></Field>
          <Field label="New password" htmlFor="pw-new" hint="At least 8 characters"><input id="pw-new" type="password" autoComplete="new-password" required minLength={8} className="field" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} /></Field>
          <Field label="Confirm new password" htmlFor="pw-conf"><input id="pw-conf" type="password" autoComplete="new-password" required className="field" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} /></Field>
          <Button type="submit" loading={mut.isPending}>Update password</Button>
        </form>
      </CardBody>
    </Card>
  );
}

/** The prompt pasted into Google Flow for every automatic video (the default prompt template). */
function VideoPrompt() {
  const qc = useQueryClient();
  const templates = useQuery({ queryKey: ['prompt-templates'], queryFn: () => get<PromptTemplate[]>('/prompt-templates') });
  const current = templates.data?.find((t) => t.isDefault) ?? null;
  const [text, setText] = useState('');
  useEffect(() => setText(current?.prompt ?? ''), [current?.id, current?.prompt]);
  const save = useMutation({
    mutationFn: () =>
      current
        ? patch(`/prompt-templates/${current.id}`, { prompt: text })
        : post('/prompt-templates', { name: 'Flow video prompt', category: 'google-flow', prompt: text, isDefault: true }),
    onSuccess: () => { toast.success('Video prompt saved'); qc.invalidateQueries({ queryKey: ['prompt-templates'] }); },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <Card className="lg:col-span-2">
      <CardHeader
        title="Video prompt (Google Flow)"
        icon={<Clapperboard className="size-4" />}
        description="Pasted into Flow for every video, with the post's image. Flow's own settings (Video, 9:16, 360p, 4 s, x1) are used as you set them in Flow."
      />
      <CardBody className="space-y-3">
        <p className="text-xs text-slate-500">
          The country follows the language each post is translated into. Use <code>{'{country}'}</code>, <code>{'{adjective}'}</code>, <code>{'{language}'}</code> (or <code>{'{COUNTRY}'}</code>… in capitals),{' '}
          <code>{'{flag_design}'}</code>, <code>{'{flag_short}'}</code>, <code>{'{settings}'}</code>, <code>{'{cities}'}</code>: they become e.g. Italy, Italian, the Italian flag…
        </p>
        <textarea className="field min-h-64 w-full font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste your Flow prompt here" />
        <div className="flex items-center gap-3">
          <Button size="sm" loading={save.isPending} disabled={!text.trim() || text === (current?.prompt ?? '')} onClick={() => save.mutate()}>Save prompt</Button>
          <span className="text-xs text-slate-400">{text.length.toLocaleString()} / 20,000 characters</span>
        </div>
      </CardBody>
    </Card>
  );
}
