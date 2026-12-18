import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button, Field, Modal } from '@/components/ui';
import { LANGUAGES } from '@/lib/format';
import { errorMessage, get, patch } from '@/services/api';
import type { PostDetail, Source } from '@/types';

export function EditPostModal({ post, open, onClose }: { post: PostDetail; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const sources = useQuery({ queryKey: ['sources', 'all'], queryFn: () => get<Source[]>('/sources'), enabled: open });
  const [form, setForm] = useState({ sourceId: '', postUrl: '', originalCaption: '', originalLanguage: 'en', articleUrl: '', collectedAt: '', notes: '' });

  useEffect(() => {
    if (open)
      setForm({
        sourceId: post.sourceId ?? '',
        postUrl: post.postUrl ?? '',
        originalCaption: post.originalCaption,
        originalLanguage: post.originalLanguage,
        articleUrl: post.articleUrl ?? '',
        collectedAt: post.collectedAt.slice(0, 10),
        notes: post.notes ?? '',
      });
  }, [open, post]);

  const save = useMutation({
    mutationFn: () => patch<PostDetail>(`/posts/${post.id}`, form),
    onSuccess: () => {
      toast.success('Post updated');
      qc.invalidateQueries({ queryKey: ['post', post.id] });
      qc.invalidateQueries({ queryKey: ['posts'] });
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const set = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }));
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Edit post details"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="edit-post" loading={save.isPending}>Save</Button>
        </>
      }
    >
      <form id="edit-post" className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Source" htmlFor="e-source">
            <select id="e-source" className="field" value={form.sourceId} onChange={(e) => set({ sourceId: e.target.value })}>
              <option value="">— No source —</option>
              {sources.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Original language" htmlFor="e-lang">
            <select id="e-lang" className="field" value={form.originalLanguage} onChange={(e) => set({ originalLanguage: e.target.value })}>
              {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Facebook post URL" htmlFor="e-url">
          <input id="e-url" type="url" className="field" value={form.postUrl} onChange={(e) => set({ postUrl: e.target.value })} />
        </Field>
        <Field label="Original caption" required htmlFor="e-caption" hint="Changing the caption does not change existing translations — translate again afterwards.">
          <textarea id="e-caption" className="field" rows={6} required value={form.originalCaption} onChange={(e) => set({ originalCaption: e.target.value })} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Related article URL" htmlFor="e-article">
            <input id="e-article" type="url" className="field" value={form.articleUrl} onChange={(e) => set({ articleUrl: e.target.value })} />
          </Field>
          <Field label="Collection date" htmlFor="e-date">
            <input id="e-date" type="date" className="field" value={form.collectedAt} onChange={(e) => set({ collectedAt: e.target.value })} />
          </Field>
        </div>
        <Field label="Notes" htmlFor="e-notes">
          <textarea id="e-notes" className="field" rows={3} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </form>
    </Modal>
  );
}
