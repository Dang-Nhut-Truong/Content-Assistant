import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bot, CheckCircle2, Database, KeyRound, Languages, Lock, Plug, XCircle } from 'lucide-react';
import { Badge, Button, Card, CardBody, CardHeader, Field, PageHeader, QueryState } from '@/components/ui';
import { useAuth } from '@/hooks/useAuth';
import { useSettings } from '@/hooks/useSettings';
import { errorMessage, post } from '@/services/api';

export function SettingsPage() {
  const query = useSettings();
  const { user } = useAuth();
  const test = useMutation({
    mutationFn: () => post<{ provider: string; model: string; sample: string; durationMs: number }>('/settings/ai/test'),
    onSuccess: (r) => toast.success(`Connection OK (${r.provider}/${r.model}, ${(r.durationMs / 1000).toFixed(1)}s): “${r.sample}”`, { duration: 8000 }),
    onError: (err) => toast.error(errorMessage(err, 'Connection test failed')),
  });

  const deeplTest = useMutation({
    mutationFn: () => post<{ sample: string; model: string; durationMs: number; characterCount: number; characterLimit: number }>('/settings/deepl/test'),
    onSuccess: (r) =>
      toast.success(`DeepL OK: “${r.sample}” · used ${r.characterCount.toLocaleString()} of ${r.characterLimit.toLocaleString()} characters this month`, { duration: 9000 }),
    onError: (err) => toast.error(errorMessage(err, 'DeepL test failed')),
  });

  return (
    <>
      <PageHeader title="Settings" description="Configuration status. Secrets are stored in backend/.env and never sent to the browser." />
      <QueryState query={query}>
        {(s) => (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="lg:col-span-2">
              <CardHeader
                title="AI translation provider"
                icon={<Bot className="size-4" />}
                description="Every provider with a key can be picked in “Translate with”. AI_PROVIDER is the default."
                actions={
                  user?.role === 'ADMIN' && (
                    <Button variant="secondary" loading={test.isPending} disabled={!s.ai.configured} onClick={() => test.mutate()}>Test connection</Button>
                  )
                }
              />
              <CardBody className="space-y-5">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm text-slate-500">Active:</span>
                  <Badge tone="blue">{s.ai.providerLabel}</Badge>
                  <Badge>{s.ai.model}</Badge>
                  {s.ai.configured ? <Badge tone="green"><CheckCircle2 className="size-3" /> Configured</Badge> : <Badge tone="red"><XCircle className="size-3" /> Not configured</Badge>}
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  {s.ai.available.map((p) => (
                    <div key={p.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-800">{p.label}</span>
                        {p.configured ? <CheckCircle2 className="size-4 text-emerald-500" /> : <XCircle className="size-4 text-slate-300" />}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">AI_PROVIDER={p.id} · key: <code>{p.credentialEnv}</code></p>
                      <p className="text-xs text-slate-500">Model: {p.model ?? p.defaultModel}</p>
                    </div>
                  ))}
                </div>
                {!s.ai.configured && (
                  <div className="rounded-lg bg-slate-900 p-4 text-sm text-slate-200">
                    <p className="mb-2 flex items-center gap-2 font-medium text-white"><KeyRound className="size-4" /> Setup</p>
                    <ol className="list-decimal space-y-1 pl-5 text-slate-300">
                      <li>Open <code className="text-amber-300">backend/.env</code></li>
                      <li>Set <code className="text-amber-300">AI_PROVIDER</code> (anthropic, openai or gemini) and the matching API key, e.g. <code className="text-amber-300">{s.ai.credentialEnv}=…</code></li>
                      <li>Optionally set <code className="text-amber-300">AI_MODEL</code> to override the default model</li>
                      <li>Restart the backend (<code className="text-amber-300">npm run dev</code>)</li>
                    </ol>
                    <p className="mt-3 text-xs text-slate-400">Until then, translations can be written manually — the app never shows a fake AI translation.</p>
                  </div>
                )}
              </CardBody>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader
                title="DeepL (caption translator)"
                icon={<Languages className="size-4" />}
                description="A second caption translator you can pick in “Translate with”, e.g. when the AI provider is out of quota. Free plan: 500,000 characters per month. Articles always need the AI provider."
                actions={
                  user?.role === 'ADMIN' && (
                    <Button variant="secondary" loading={deeplTest.isPending} disabled={!s.deepl.configured} onClick={() => deeplTest.mutate()}>Test DeepL</Button>
                  )
                }
              />
              <CardBody className="space-y-3 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  {s.deepl.configured ? (
                    <>
                      <Badge tone="green"><CheckCircle2 className="size-3" /> Configured</Badge>
                      <Badge>{s.deepl.plan === 'free' ? 'DeepL API Free' : 'DeepL API Pro'}</Badge>
                    </>
                  ) : (
                    <Badge><XCircle className="size-3" /> Not configured</Badge>
                  )}
                </div>
                {!s.deepl.configured && (
                  <ol className="list-decimal space-y-1 pl-5 text-slate-600">
                    <li>Create a free account at <a className="text-brand-600 hover:underline" href="https://www.deepl.com/pro-api" target="_blank" rel="noopener noreferrer">deepl.com/pro-api</a> (DeepL API Free: 500,000 characters per month)</li>
                    <li>Copy the key from <b>Account → API Keys</b> (free keys end with <code>:fx</code>)</li>
                    <li>Set <code className="rounded bg-slate-100 px-1">DEEPL_API_KEY=…</code> in <code className="rounded bg-slate-100 px-1">backend/.env</code> and restart the backend</li>
                  </ol>
                )}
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
