import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CalendarClock, Trash2 } from 'lucide-react';
import { Button, Card, CardBody, CardHeader, CopyButton } from '@/components/ui';
import { formatDate } from '@/lib/format';
import { del, errorMessage, get } from '@/services/api';
import { commentFor, type FacebookScheduleRow } from './facebookSchedule';
import { FillBusinessSuiteModal } from './FillBusinessSuiteModal';

/** The post's Facebook schedules (made in Meta Business Suite) and a button to fill Business Suite. */
export function FacebookScheduleSection({ postId, step }: { postId: string; step?: React.ReactNode }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const rows = useQuery({ queryKey: ['facebook', 'schedules', postId], queryFn: () => get<FacebookScheduleRow[]>(`/facebook/schedules?postId=${postId}`) });
  const remove = useMutation({
    mutationFn: (id: string) => del(`/facebook/schedules/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['facebook'] }),
    onError: (err) => toast.error(errorMessage(err)),
  });

  return (
    <Card>
      <CardHeader
        title={<span className="flex items-center gap-2">{step} Facebook</span>}
        description="Filled into Meta Business Suite by the extension; you check it and post it there. Comment the WordPress link once the post is live."
        actions={<Button size="sm" icon={<CalendarClock className="size-3.5" />} onClick={() => setOpen(true)}>Fill Business Suite</Button>}
      />
      <CardBody className="space-y-2 text-sm">
        {!rows.data?.length && <p className="text-slate-500">Not scheduled on Facebook from the app yet.</p>}
        {rows.data?.map((r) => {
          const live = new Date(r.scheduledAt) <= new Date();
          return (
            <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-2">
              <span className="min-w-0 flex-1">
                {r.kind === 'video' ? 'Video' : 'Photo'} on <b>{r.page?.name ?? 'a Page'}</b> · {formatDate(r.scheduledAt)}
                {live ? <span className="text-emerald-700"> · live: add the comment</span> : null}
              </span>
              {r.link && <CopyButton text={commentFor(r.link, r.kind)} label="Copy comment" />}
              <Button size="sm" variant="secondary" icon={<Trash2 className="size-3.5" />} loading={remove.isPending} onClick={() => remove.mutate(r.id)} title="Forget this schedule (it frees the time in the app; delete the post in Business Suite yourself)" />
            </div>
          );
        })}
      </CardBody>
      {open && <FillBusinessSuiteModal open postIds={[postId]} onClose={() => setOpen(false)} />}
    </Card>
  );
}
