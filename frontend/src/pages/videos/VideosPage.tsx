import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Clapperboard } from 'lucide-react';
import { Card, EmptyState, PageHeader, Pagination, QueryState, SearchInput, StatusBadge, Tabs, WorkflowBadge } from '@/components/ui';
import { useUrlState } from '@/hooks/useUrlState';
import { formatDate, truncate } from '@/lib/format';
import { get } from '@/services/api';
import type { Paged, VideoStatus, WorkflowStatus } from '@/types';
import { PromptTemplatesPanel } from './PromptTemplatesPanel';

interface QueueItem {
  id: string;
  originalCaption: string;
  finalCaption: string | null;
  status: WorkflowStatus;
  collectedAt: string;
  source: { name: string } | null;
  images: { id: string; url: string }[];
  videos: { id: string; status: VideoStatus; isSelected: boolean }[];
}

export function VideosPage() {
  const [f, setF] = useUrlState({ view: 'queue', filter: 'needs_video', search: '', page: '1' });
  return (
    <>
      <PageHeader title="Video Generator" description="Generate videos from the collected images with Google Flow, then upload them here" />
      <div className="mb-5">
        <Tabs value={f.view as 'queue' | 'templates'} onChange={(view) => setF({ view })} tabs={[{ value: 'queue', label: 'Video queue' }, { value: 'templates', label: 'Prompt templates' }]} />
      </div>
      {f.view === 'templates' ? <PromptTemplatesPanel /> : <Queue f={f} setF={setF} />}
    </>
  );
}

function Queue({ f, setF }: { f: { filter: string; search: string; page: string }; setF: (p: Record<string, string>) => void }) {
  const query = useQuery({
    queryKey: ['video-queue', f.filter, f.search, f.page],
    queryFn: () => get<Paged<QueueItem>>('/videos/queue', { filter: f.filter, search: f.search || undefined, page: f.page }),
    placeholderData: (prev) => prev,
  });
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
        <SearchInput value={f.search} onChange={(search) => setF({ search })} />
        <select className="field w-auto" value={f.filter} onChange={(e) => setF({ filter: e.target.value })} aria-label="Filter">
          <option value="needs_video">Needs a video</option>
          <option value="in_progress">Generating in Flow</option>
          <option value="ready">Video ready</option>
          <option value="all">All posts with images</option>
        </select>
      </div>
      <QueryState query={query}>
        {(data) =>
          data.items.length === 0 ? (
            <EmptyState icon={<Clapperboard className="size-6" />} title="No posts here" description="Posts need at least one image to appear in the video queue." />
          ) : (
            <>
              <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-3">
                {data.items.map((p) => {
                  const ready = p.videos.find((v) => v.status === 'READY');
                  const latest = p.videos[0];
                  return (
                    <Link key={p.id} to={`/videos/${p.id}`} className="card group overflow-hidden transition hover:border-brand-300 hover:shadow">
                      <div className="relative grid aspect-video grid-cols-3 gap-0.5 bg-slate-100">
                        {p.images.slice(0, 3).map((img) => <img key={img.id} src={img.url} alt="" loading="lazy" className="size-full object-cover" />)}
                        {p.images.length > 3 && <span className="absolute bottom-1.5 right-1.5 rounded bg-slate-900/70 px-1.5 text-xs text-white">+{p.images.length - 3}</span>}
                      </div>
                      <div className="space-y-2 p-4">
                        <p className="line-clamp-2 text-sm text-slate-700">{truncate(p.finalCaption ?? p.originalCaption, 120)}</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <WorkflowBadge status={p.status} />
                          {ready ? <StatusBadge status="READY" label="Video ready" /> : latest ? <StatusBadge status={latest.status} /> : <StatusBadge status="NONE" label="No video" />}
                        </div>
                        <p className="text-xs text-slate-400">{p.source?.name ?? 'No source'} · {formatDate(p.collectedAt, false)}</p>
                      </div>
                    </Link>
                  );
                })}
              </div>
              <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onChange={(page) => setF({ page: String(page) })} />
            </>
          )
        }
      </QueryState>
    </Card>
  );
}
