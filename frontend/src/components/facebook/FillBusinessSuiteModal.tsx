import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Button, Field, Modal } from '@/components/ui';
import { formatDate } from '@/lib/format';
import { errorMessage, post } from '@/services/api';
import { fillBusinessSuite, useFacebookPages, useFacebookStatus, type Plan, type PlanRow, type PostKind } from './facebookSchedule';

/**
 * Fills Meta Business Suite's bulk tool of one Page with these posts (photos or videos, captions,
 * free posting times); the user checks it there and presses "Đăng", then confirms here.
 */
export function FillBusinessSuiteModal({ postIds, open, onClose }: { postIds: string[]; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const pages = useFacebookPages();
  const status = useFacebookStatus();
  const [pageId, setPageId] = useState('');
  const [kind, setKind] = useState<PostKind>('photo');
  const [sent, setSent] = useState<PlanRow[] | null>(null);
  const page = pageId || pages.data?.[0]?.id || '';

  const plan = useQuery({
    queryKey: ['facebook', 'plan', page, kind, postIds.join(',')],
    queryFn: () => post<Plan>('/facebook/plan', { pageId: page, postIds, kind }),
    enabled: open && Boolean(page) && !sent,
  });

  const fill = useMutation({
    mutationFn: async () => {
      await fillBusinessSuite(plan.data!);
      return plan.data!.rows.filter((r) => !r.skip);
    },
    onSuccess: (rows) => {
      setSent(rows);
      toast.success('Business Suite opened in a new tab: check it there and press “Đăng”');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const mark = useMutation({
    mutationFn: () => post<{ created: number }>('/facebook/schedules', { pageId: page, kind, items: sent!.map((r) => ({ postId: r.postId, scheduledAt: r.at })) }),
    onSuccess: (r) => {
      toast.success(`${r.created} post(s) noted as scheduled`);
      void qc.invalidateQueries({ queryKey: ['facebook'] });
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const rows = plan.data?.rows ?? [];
  const ready = rows.filter((r) => !r.skip);
  const skipped = rows.filter((r) => r.skip);
  const pageName = pages.data?.find((p) => p.id === page)?.name;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Fill Meta Business Suite"
      description={`${postIds.length} post(s). The extension fills the Page's bulk tool; you check it and press “Đăng” yourself.`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          {sent ? (
            <Button loading={mark.isPending} onClick={() => mark.mutate()}>I posted them</Button>
          ) : (
            <Button loading={fill.isPending} disabled={!ready.length || plan.isFetching} onClick={() => fill.mutate()}>Open Business Suite and fill</Button>
          )}
        </div>
      }
    >
      <div className="space-y-4 text-sm">
        {pages.data && !pages.data.length ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-800">
            Add your Facebook Pages first in <Link to="/settings" className="underline">Settings</Link> (name and the asset_id from the Business Suite address).
          </p>
        ) : sent ? (
          <div className="space-y-2">
            <p>In the Business Suite tab ({pageName}): check each {kind === 'photo' ? 'row' : 'video'}{kind === 'video' ? ' and set its time' : ''}, then press <b>Đăng</b>. Then come back and press <b>I posted them</b> so these times count as taken.</p>
            <ul className="max-h-60 space-y-1 overflow-auto rounded-lg bg-slate-50 p-3 text-slate-600">
              {sent.map((r, i) => <li key={r.postId}>{i + 1}. {r.at ? formatDate(r.at) : 'no time'}</li>)}
            </ul>
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Page">
                <select className="w-full rounded-lg border border-slate-300 px-3 py-2" value={page} onChange={(e) => setPageId(e.target.value)}>
                  {pages.data?.map((p) => <option key={p.id} value={p.id}>{p.name}{p.account ? ` (${p.account})` : ''}</option>)}
                </select>
              </Field>
              <Field label="Post as">
                <select className="w-full rounded-lg border border-slate-300 px-3 py-2" value={kind} onChange={(e) => setKind(e.target.value as PostKind)}>
                  <option value="photo">Photo posts (bulk schedule posts)</option>
                  <option value="video">Videos (bulk upload videos)</option>
                </select>
              </Field>
            </div>
            {plan.isLoading ? (
              <p className="text-slate-500">Working out the times…</p>
            ) : plan.isError ? (
              <p className="text-red-600">{errorMessage(plan.error)}</p>
            ) : plan.data && (
              <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-slate-600">
                {ready.length > 0 && <p><b>{ready.length}</b> post(s): {formatDate(ready[0].at)} → {formatDate(ready[ready.length - 1].at)}</p>}
                {skipped.length > 0 && <p className="text-amber-700">{skipped.length} skipped: {skipped[0].skip}{skipped.length > 1 ? '…' : ''}</p>}
                {!ready.length && !skipped.length && <p>Nothing to post.</p>}
                {status.data && <p className="text-xs">Daily {kind} times on each Page: {(kind === 'video' ? status.data.videoSlots : status.data.photoSlots).join(', ')}</p>}
              </div>
            )}
            <p className="text-xs text-slate-500">
              Use the browser where the extension is installed and you are logged in to the Facebook account that manages this Page.
              Times you schedule yourself in Business Suite are not known to the app.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
