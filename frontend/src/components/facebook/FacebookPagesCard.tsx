import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Share2, Trash2 } from 'lucide-react';
import { Button, Card, CardBody, CardHeader } from '@/components/ui';
import { del, errorMessage, post } from '@/services/api';
import { useFacebookPages } from './facebookSchedule';

/** The Facebook Pages posts are filled into Meta Business Suite for (name + asset_id). */
export function FacebookPagesCard() {
  const qc = useQueryClient();
  const pages = useFacebookPages();
  const [form, setForm] = useState({ name: '', assetId: '', account: '' });
  const add = useMutation({
    mutationFn: () => post('/facebook/pages', { name: form.name, assetId: form.assetId.replace(/\D/g, '') || form.assetId, account: form.account || null }),
    onSuccess: () => {
      toast.success('Page added');
      setForm({ name: '', assetId: '', account: form.account });
      void qc.invalidateQueries({ queryKey: ['facebook', 'pages'] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => del(`/facebook/pages/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['facebook'] }),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    // A pasted Business Suite address works too: keep only the asset_id
    const fromUrl = /asset_id=(\d+)/.exec(form.assetId)?.[1];
    if (fromUrl) form.assetId = fromUrl;
    add.mutate();
  };
  const input = 'rounded-lg border border-slate-300 px-3 py-1.5 text-sm';

  return (
    <Card className="lg:col-span-2">
      <CardHeader
        title="Facebook Pages"
        icon={<Share2 className="size-4" />}
        description="Pages to fill Meta Business Suite for. The asset_id is the number after asset_id= in the Business Suite address when that Page is open."
      />
      <CardBody className="space-y-3 text-sm">
        {pages.data?.map((p) => (
          <div key={p.id} className="flex items-center gap-2 border-b border-slate-100 py-1.5 last:border-0">
            <span className="min-w-0 flex-1"><b>{p.name}</b> · {p.assetId}{p.account ? <span className="text-slate-500"> · {p.account}</span> : null}</span>
            <Button size="sm" variant="secondary" icon={<Trash2 className="size-3.5" />} loading={remove.isPending} onClick={() => window.confirm(`Remove ${p.name}? Its schedules in the app are removed too.`) && remove.mutate(p.id)} />
          </div>
        ))}
        {pages.data && !pages.data.length && <p className="text-slate-500">No Pages yet.</p>}
        <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
          <input className={input} placeholder="Page name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <input className={`${input} w-64`} placeholder="asset_id (or the Business Suite address)" value={form.assetId} onChange={(e) => setForm({ ...form, assetId: e.target.value })} required />
          <input className={input} placeholder="Account / Edge profile (optional)" value={form.account} onChange={(e) => setForm({ ...form, account: e.target.value })} />
          <Button size="sm" type="submit" loading={add.isPending}>Add Page</Button>
        </form>
      </CardBody>
    </Card>
  );
}
