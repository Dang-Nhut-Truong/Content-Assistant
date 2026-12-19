import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCircle2, Globe, Pencil, Plus, RefreshCw, Unplug, XCircle } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, Field, useConfirm } from '@/components/ui';
import { timeAgo } from '@/lib/format';
import { del, errorMessage, patch, post } from '@/services/api';
import type { WordPressSite } from '@/types';

/** Step 1: the WordPress site (address + login). The password is kept on the server only. */
export function WordPressSiteCard({ sites, siteId, onSelect }: { sites: WordPressSite[]; siteId: string; onSelect: (id: string) => void }) {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<WordPressSite | 'new' | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['wordpress', 'sites'] });

  const test = useMutation({
    mutationFn: (id: string) => post<WordPressSite>(`/wordpress/sites/${id}/test`),
    onSuccess: (s) => { toast.success(`Connected as ${s.wpUserName}`); refresh(); },
    onError: (err) => { toast.error(errorMessage(err)); refresh(); },
  });

  const remove = async (s: WordPressSite) => {
    const ok = await confirm({
      title: `Disconnect ${s.name}?`,
      message: 'The saved address and login for this site are deleted from this app. Articles already published stay on the WordPress site. You can connect another site afterwards.',
      confirmLabel: 'Disconnect',
      danger: true,
    });
    if (!ok) return;
    try {
      await del(`/wordpress/sites/${s.id}`);
      toast.success(`${s.name} disconnected`);
      const rest = sites.filter((x) => x.id !== s.id);
      if (s.id === siteId && rest[0]) onSelect(rest[0].id);
      if (!rest.length) setEditing('new');
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const showForm = editing !== null || sites.length === 0;

  return (
    <Card>
      <CardHeader
        title="WordPress site"
        description="The news site the articles are published on, and the account that logs in"
        actions={sites.length > 0 && !showForm && <Button size="sm" variant="secondary" icon={<Plus className="size-3.5" />} onClick={() => setEditing('new')}>Connect another site</Button>}
      />
      <CardBody>
        {showForm ? (
          <>
            {editing && editing !== 'new' && <p className="mb-4 text-sm text-slate-600">Change the address or the account of <strong>{editing.name}</strong>. The new login is checked before it replaces the old one.</p>}
            <SiteForm
              site={editing && editing !== 'new' ? editing : null}
              onCancel={sites.length ? () => setEditing(null) : undefined}
              onSaved={(s) => { setEditing(null); onSelect(s.id); refresh(); }}
            />
          </>
        ) : (
          <ul className="space-y-3">
            {sites.map((s) => {
              const inUse = s.id === siteId;
              return (
                <li key={s.id} className={`flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm ${inUse ? 'border-brand-300 bg-brand-50/50' : 'border-slate-200 bg-slate-50'}`}>
                  <Globe className="size-5 shrink-0 text-slate-400" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-800">{s.name}</span>
                      {inUse && sites.length > 1 && <span className="rounded-full bg-brand-600 px-2 py-0.5 text-[11px] font-medium text-white">In use</span>}
                    </div>
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-xs text-brand-600 hover:underline">{s.url}</a>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs">
                      {s.lastError ? (
                        <><XCircle className="size-3.5 shrink-0 text-red-500" /><span className="text-red-600">{s.lastError}</span></>
                      ) : (
                        <>
                          <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" />
                          <span className="text-slate-600">
                            Logged in as <strong>{s.wpUserName ?? s.username}</strong>
                            {s.authMode === 'basic' ? ' (application password)' : ''}
                            {s.lastCheckedAt ? ` · checked ${timeAgo(s.lastCheckedAt)}` : ''}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  {!inUse && <Button size="sm" variant="secondary" onClick={() => onSelect(s.id)}>Use this site</Button>}
                  <Button size="sm" variant="secondary" loading={test.isPending && test.variables === s.id} icon={<RefreshCw className="size-3.5" />} onClick={() => test.mutate(s.id)}>Test</Button>
                  <Button size="sm" variant="secondary" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(s)}>Edit</Button>
                  <Button size="sm" variant="secondary" icon={<Unplug className="size-3.5 text-red-500" />} className="text-red-600" onClick={() => remove(s)}>Disconnect</Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

function SiteForm({ site, onSaved, onCancel }: { site: WordPressSite | null; onSaved: (s: WordPressSite) => void; onCancel?: () => void }) {
  const [url, setUrl] = useState(site?.url ?? '');
  const [username, setUsername] = useState(site?.username ?? '');
  const [password, setPassword] = useState('');
  const [name, setName] = useState(site?.name ?? '');

  const save = useMutation({
    mutationFn: () =>
      site
        ? patch<WordPressSite>(`/wordpress/sites/${site.id}`, { url, username, name, password: password || undefined })
        : post<WordPressSite>('/wordpress/sites', { url, username, password, name: name || undefined }),
    onSuccess: (s) => { toast.success(`Logged in to ${s.name} as ${s.wpUserName}`); onSaved(s); },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Site address" required hint="e.g. https://flash.example.com">
          <input className="field" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" required autoComplete="url" />
        </Field>
        <Field label="Name (optional)">
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Shown in this app" />
        </Field>
        <Field label="Username" required>
          <input className="field" value={username} onChange={(e) => setUsername(e.target.value)} required autoComplete="off" />
        </Field>
        <Field
          label="Password"
          required={!site}
          hint={site ? 'Leave empty to keep the saved password' : 'Your WordPress password, or an Application Password (Users → Profile → Application Passwords) if the login page has a CAPTCHA or 2FA'}
        >
          <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required={!site} autoComplete="new-password" />
        </Field>
      </div>
      <p className="text-xs text-slate-500">The login is checked before it is saved. The password is stored encrypted on the server and is never sent back to the browser.</p>
      <div className="flex gap-2">
        <Button type="submit" loading={save.isPending}>{site ? 'Save & log in' : 'Log in & save'}</Button>
        {onCancel && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}

export function Step({ n }: { n: number }) {
  return <span className="flex size-6 items-center justify-center rounded-full bg-brand-600 text-xs font-semibold text-white">{n}</span>;
}
