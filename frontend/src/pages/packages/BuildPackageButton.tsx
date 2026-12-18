import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui';
import { errorMessage, get, post as apiPost } from '@/services/api';

/** Shows the package readiness checklist for a post and builds the package when everything is approved. */
export function BuildPackageButton({ postId }: { postId: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const readiness = useQuery({
    queryKey: ['readiness', postId],
    queryFn: () => get<{ ready: boolean; items: { key: string; label: string; ok: boolean; detail: string }[] }>(`/packages/readiness/${postId}`),
  });
  const build = useMutation({
    mutationFn: () => apiPost<{ id: string }>(`/packages/build/${postId}`),
    onSuccess: (p) => {
      toast.success('Content package created');
      qc.invalidateQueries({ queryKey: ['post', postId] });
      navigate(`/packages/${p.id}`);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <div className="space-y-3">
      <ul className="space-y-1.5 text-sm">
        {readiness.data?.items.map((i) => (
          <li key={i.key} className="flex items-start gap-2">
            <span className={i.ok ? 'text-emerald-600' : 'text-slate-300'}>●</span>
            <span>
              <span className={i.ok ? 'text-slate-700' : 'text-slate-500'}>{i.label}</span>
              <span className="block text-xs text-slate-400">{i.detail}</span>
            </span>
          </li>
        ))}
      </ul>
      <Button size="sm" className="w-full" disabled={!readiness.data?.ready} loading={build.isPending} onClick={() => build.mutate()}>Build package</Button>
    </div>
  );
}
