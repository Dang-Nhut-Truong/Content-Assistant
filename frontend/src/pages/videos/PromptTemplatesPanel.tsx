import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Pencil, Plus, Star, Trash2, Wand2 } from 'lucide-react';
import { Badge, Button, Card, CopyButton, EmptyState, Field, Modal, QueryState, useConfirm } from '@/components/ui';
import { del, errorMessage, get, patch, post } from '@/services/api';
import type { PromptTemplate } from '@/types';

export function PromptTemplatesPanel() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const query = useQuery({ queryKey: ['prompt-templates'], queryFn: () => get<PromptTemplate[]>('/prompt-templates') });
  const [editing, setEditing] = useState<PromptTemplate | null>(null);
  const [open, setOpen] = useState(false);

  const remove = async (t: PromptTemplate) => {
    if (!(await confirm({ title: 'Delete template?', message: `“${t.name}” will be deleted. Existing videos keep their prompt.`, confirmLabel: 'Delete', danger: true }))) return;
    try {
      await del(`/prompt-templates/${t.id}`);
      qc.invalidateQueries({ queryKey: ['prompt-templates'] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button icon={<Plus className="size-4" />} onClick={() => { setEditing(null); setOpen(true); }}>New template</Button>
      </div>
      <QueryState query={query}>
        {(templates) =>
          templates.length === 0 ? (
            <Card><EmptyState icon={<Wand2 className="size-6" />} title="No prompt templates" description="Create reusable Google Flow prompts." /></Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {templates.map((t) => (
                <Card key={t.id} className="flex flex-col p-5">
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div>
                      <h3 className="flex items-center gap-2 font-semibold text-slate-900">
                        {t.name}
                        {t.isDefault && <Star className="size-4 fill-amber-400 text-amber-400" />}
                      </h3>
                      <div className="mt-1 flex gap-2"><Badge>{t.category}</Badge><Badge tone="blue">Used {t.usageCount}×</Badge></div>
                    </div>
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" aria-label="Edit" icon={<Pencil className="size-3.5" />} onClick={() => { setEditing(t); setOpen(true); }} />
                      <Button variant="ghost" size="sm" aria-label="Delete" icon={<Trash2 className="size-3.5 text-red-500" />} onClick={() => remove(t)} />
                    </div>
                  </div>
                  {t.description && <p className="mb-2 text-sm text-slate-500">{t.description}</p>}
                  <p className="flex-1 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-700">{t.prompt}</p>
                  <div className="mt-3"><CopyButton text={t.prompt} label="Copy prompt" /></div>
                </Card>
              ))}
            </div>
          )
        }
      </QueryState>
      <TemplateModal open={open} onClose={() => setOpen(false)} template={editing} />
    </>
  );
}

function TemplateModal({ open, onClose, template }: { open: boolean; onClose: () => void; template: PromptTemplate | null }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: '', category: 'general', description: '', prompt: '', isDefault: false });
  useEffect(() => {
    if (open) setForm({ name: template?.name ?? '', category: template?.category ?? 'general', description: template?.description ?? '', prompt: template?.prompt ?? '', isDefault: template?.isDefault ?? false });
  }, [open, template]);
  const save = useMutation({
    mutationFn: () => (template ? patch(`/prompt-templates/${template.id}`, form) : post('/prompt-templates', form)),
    onSuccess: () => { toast.success('Template saved'); qc.invalidateQueries({ queryKey: ['prompt-templates'] }); onClose(); },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <Modal open={open} onClose={onClose} size="lg" title={template ? 'Edit prompt template' : 'New prompt template'}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="tpl-form" loading={save.isPending}>Save</Button></>}>
      <form id="tpl-form" className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" required htmlFor="t-name"><input id="t-name" className="field" required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Category" htmlFor="t-cat"><input id="t-cat" className="field" maxLength={60} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></Field>
        </div>
        <Field label="Description" htmlFor="t-desc"><input id="t-desc" className="field" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        <Field label="Prompt" required htmlFor="t-prompt" hint="Describe the motion and keep the subject faithful to the image.">
          <textarea id="t-prompt" className="field font-mono text-xs" rows={8} required value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="size-4 rounded border-slate-300" checked={form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} />
          Default template (pre-selected in the video workspace)
        </label>
      </form>
    </Modal>
  );
}
