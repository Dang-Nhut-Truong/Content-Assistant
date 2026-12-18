import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button, Field, Modal } from '@/components/ui';
import { errorMessage, patch, post } from '@/services/api';
import type { Source } from '@/types';

export function SourceFormModal({ open, onClose, source }: { open: boolean; onClose: () => void; source?: Source | null }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: '', url: '', description: '', isActive: true });

  useEffect(() => {
    if (open) setForm({ name: source?.name ?? '', url: source?.url ?? '', description: source?.description ?? '', isActive: source?.isActive ?? true });
  }, [open, source]);

  const mutation = useMutation({
    mutationFn: () => {
      const body = { ...form, description: form.description || null };
      return source ? patch<Source>(`/sources/${source.id}`, body) : post<Source>('/sources', body);
    },
    onSuccess: () => {
      toast.success(source ? 'Source updated' : 'Source added');
      qc.invalidateQueries({ queryKey: ['sources'] });
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    mutation.mutate();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={source ? 'Edit source' : 'Add Facebook source'}
      description="A Facebook Page you collect posts from."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="source-form" loading={mutation.isPending}>{source ? 'Save changes' : 'Add source'}</Button>
        </>
      }
    >
      <form id="source-form" onSubmit={submit} className="space-y-4">
        <Field label="Page name" required htmlFor="s-name">
          <input id="s-name" className="field" required maxLength={150} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Amazing Animal Stories" />
        </Field>
        <Field label="Facebook Page URL" required htmlFor="s-url" hint="Duplicates are detected automatically (m./www., tracking parameters, letter case).">
          <input id="s-url" className="field" type="url" required value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://www.facebook.com/pagename" />
        </Field>
        <Field label="Description" htmlFor="s-desc">
          <textarea id="s-desc" className="field" rows={3} maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What kind of content does this page post?" />
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="size-4 rounded border-slate-300 text-brand-600" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
          Active (shown first when collecting)
        </label>
      </form>
    </Modal>
  );
}
