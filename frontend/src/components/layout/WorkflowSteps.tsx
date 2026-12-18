import clsx from 'clsx';
import { Check, X } from 'lucide-react';
import { Link } from 'react-router';
import type { PostDetail } from '@/types';

type StepState = 'done' | 'current' | 'failed' | 'todo' | 'skipped';

/** Visual pipeline of the independent tracks of a post. */
export function WorkflowSteps({ post }: { post: PostDetail }) {
  const readyVideo = post.videos.some((v) => v.status === 'READY');
  const latestVideo = post.videos[0];
  const steps: { label: string; state: StepState; to: string; detail: string }[] = [
    { label: 'Collected', state: 'done', to: `/posts/${post.id}`, detail: `${post.images.length} image(s)` },
    {
      label: 'Caption',
      state: post.captionStatus === 'APPROVED' ? 'done' : post.captionStatus === 'FAILED' ? 'failed' : post.captionStatus === 'NONE' ? 'todo' : 'current',
      to: `/translations/${post.id}`,
      detail: post.captionStatus === 'TRANSLATED' ? 'Needs review' : post.captionStatus.toLowerCase(),
    },
    {
      label: 'Video',
      state: readyVideo ? 'done' : latestVideo?.status === 'FAILED' ? 'failed' : latestVideo ? 'current' : 'todo',
      to: `/videos/${post.id}`,
      detail: readyVideo ? 'Ready' : latestVideo ? latestVideo.status.toLowerCase() : 'Not started',
    },
    {
      label: 'Article',
      state: !post.article ? 'skipped' : post.article.status === 'APPROVED' ? 'done' : post.article.status === 'FAILED' ? 'failed' : post.article.status === 'DRAFT' ? 'todo' : 'current',
      to: post.article ? `/articles/${post.article.id}` : `/posts/${post.id}`,
      detail: post.article ? post.article.status.toLowerCase() : 'No article',
    },
    {
      label: 'Package',
      state: post.package?.status === 'COMPLETED' ? 'done' : post.package ? 'current' : 'todo',
      to: post.package ? `/packages/${post.package.id}` : `/packages`,
      detail: post.package ? post.package.status.toLowerCase() : 'Not built',
    },
  ];

  return (
    <ol className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      {steps.map((s, i) => (
        <li key={s.label}>
          <Link to={s.to} className="group flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 transition hover:border-brand-300">
            <span
              className={clsx(
                'flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                s.state === 'done' && 'bg-emerald-500 text-white',
                s.state === 'current' && 'bg-brand-600 text-white',
                s.state === 'failed' && 'bg-red-500 text-white',
                s.state === 'todo' && 'bg-slate-100 text-slate-500',
                s.state === 'skipped' && 'bg-slate-50 text-slate-300',
              )}
            >
              {s.state === 'done' ? <Check className="size-4" /> : s.state === 'failed' ? <X className="size-4" /> : i + 1}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-slate-800">{s.label}</span>
              <span className="block truncate text-xs capitalize text-slate-500">{s.detail}</span>
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
