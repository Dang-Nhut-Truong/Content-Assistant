import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Image as ImageIcon, PackageCheck, Sparkles } from 'lucide-react';
import { Card, CardHeader, EmptyState, PageHeader, Pagination, QueryState, SearchInput, StatusBadge, Tabs } from '@/components/ui';
import { BuildPackageButton } from './BuildPackageButton';
import { useUrlState } from '@/hooks/useUrlState';
import { formatDate, timeAgo, truncate } from '@/lib/format';
import { get } from '@/services/api';
import type { Paged, PackageStatus } from '@/types';

interface PackageListItem {
  id: string;
  postId: string;
  status: PackageStatus;
  captionFi: string | null;
  articleTitleFi: string | null;
  completedAt: string | null;
  lastExportedAt: string | null;
  updatedAt: string;
  sourceName: string | null;
  thumbnail: string | null;
  videoUrl: string | null;
}

interface Candidate {
  id: string;
  finalCaption: string | null;
  updatedAt: string;
  source: { name: string } | null;
  article: { finnishTitle: string | null } | null;
  thumbnail: string | null;
}

export function PackagesPage() {
  const [f, setF] = useUrlState({ status: 'READY', search: '', page: '1' });
  const candidates = useQuery({ queryKey: ['package-candidates'], queryFn: () => get<Candidate[]>('/packages/candidates') });
  const query = useQuery({
    queryKey: ['packages', f],
    queryFn: () => get<Paged<PackageListItem>>('/packages', { status: f.status === 'ALL' ? undefined : f.status, search: f.search || undefined, page: f.page }),
    placeholderData: (prev) => prev,
  });

  return (
    <>
      <PageHeader title="Content Packages" description="Everything you need to publish manually — video, Finnish caption, Finnish article and links" />
      {candidates.data && candidates.data.length > 0 && (
        <Card className="mb-6 border-emerald-200">
          <CardHeader title={<span className="flex items-center gap-2"><Sparkles className="size-4 text-emerald-600" /> Ready to package ({candidates.data.length})</span>} description="These posts have an approved caption, a ready video and an approved article (if any)." />
          <div className="grid gap-4 p-4 md:grid-cols-2 xl:grid-cols-3">
            {candidates.data.map((c) => (
              <div key={c.id} className="flex gap-3 rounded-lg border border-slate-200 p-3">
                <div className="size-16 shrink-0 overflow-hidden rounded-md bg-slate-100">{c.thumbnail && <img src={c.thumbnail} alt="" className="size-full object-cover" />}</div>
                <div className="min-w-0 flex-1 space-y-2">
                  <Link to={`/posts/${c.id}`} className="line-clamp-2 text-sm text-slate-700 hover:text-brand-700">{truncate(c.finalCaption, 90)}</Link>
                  <BuildPackageButton postId={c.id} />
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
      <Card>
        <div className="px-4 pt-2">
          <Tabs value={f.status as 'READY' | 'COMPLETED' | 'ALL'} onChange={(status) => setF({ status })} tabs={[{ value: 'READY', label: 'Ready to publish' }, { value: 'COMPLETED', label: 'Completed' }, { value: 'ALL', label: 'All' }]} />
        </div>
        <div className="border-b border-slate-100 p-4"><SearchInput value={f.search} onChange={(search) => setF({ search })} placeholder="Search caption or title…" /></div>
        <QueryState query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <EmptyState icon={<PackageCheck className="size-6" />} title="No packages" description="Build a package once a post has an approved caption, a ready video and (optionally) an approved article." />
            ) : (
              <>
                <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-3">
                  {data.items.map((p) => (
                    <Link key={p.id} to={`/packages/${p.id}`} className="card overflow-hidden transition hover:border-brand-300 hover:shadow">
                      <div className="relative aspect-video bg-slate-900">
                        {p.thumbnail ? <img src={p.thumbnail} alt="" className="size-full object-cover opacity-90" /> : <ImageIcon className="m-auto size-8 text-slate-600" />}
                        <span className="absolute left-2 top-2"><StatusBadge status={p.status} /></span>
                      </div>
                      <div className="space-y-1.5 p-4">
                        <p className="line-clamp-2 text-sm font-medium text-slate-800">{p.articleTitleFi ?? truncate(p.captionFi, 80)}</p>
                        <p className="line-clamp-2 text-xs text-slate-500">{truncate(p.captionFi, 120)}</p>
                        <p className="text-xs text-slate-400">
                          {p.sourceName ?? 'No source'} · {p.completedAt ? `completed ${formatDate(p.completedAt, false)}` : `updated ${timeAgo(p.updatedAt)}`}
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
                <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onChange={(page) => setF({ page: String(page) })} />
              </>
            )
          }
        </QueryState>
      </Card>
    </>
  );
}
