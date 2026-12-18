import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { Card, EmptyState, PageHeader, Pagination, QueryState, SearchInput, StatusBadge } from '@/components/ui';
import { useUrlState } from '@/hooks/useUrlState';
import { timeAgo, truncate } from '@/lib/format';
import { get } from '@/services/api';
import type { ArticleStatus, Paged, UsagePermission } from '@/types';

interface ArticleListItem {
  id: string;
  postId: string;
  originalUrl: string | null;
  originalTitle: string | null;
  finnishTitle: string | null;
  status: ArticleStatus;
  usagePermission: UsagePermission;
  categories: string[];
  tags: string[];
  updatedAt: string;
  hasOriginalContent: boolean;
  featuredImageUrl: string | null;
  post: { originalCaption: string; source: { name: string } | null };
}

const STATUSES: ArticleStatus[] = ['DRAFT', 'TRANSLATING', 'TRANSLATED', 'APPROVED', 'REJECTED', 'FAILED'];

export function ArticlesPage() {
  const [f, setF] = useUrlState({ search: '', status: '', page: '1' });
  const query = useQuery({
    queryKey: ['articles', f],
    queryFn: () => get<Paged<ArticleListItem>>('/articles', { search: f.search || undefined, status: f.status || undefined, page: f.page }),
    placeholderData: (prev) => prev,
  });
  return (
    <>
      <PageHeader title="Article Manager" description="Related articles, their Finnish versions and WordPress metadata" />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
          <SearchInput value={f.search} onChange={(search) => setF({ search })} placeholder="Search titles, URL…" />
          <select className="field w-auto" value={f.status} onChange={(e) => setF({ status: e.target.value })} aria-label="Status">
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>)}
          </select>
        </div>
        <QueryState query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <EmptyState icon={<FileText className="size-6" />} title="No articles" description="Articles are created when you add a related article URL to a collected post." />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr>
                        <th className="table-head">Article</th>
                        <th className="table-head">Original content</th>
                        <th className="table-head">Usage rights</th>
                        <th className="table-head">Status</th>
                        <th className="table-head">Updated</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.items.map((a) => (
                        <tr key={a.id} className="hover:bg-slate-50">
                          <td className="table-cell">
                            <Link to={`/articles/${a.id}`} className="flex items-center gap-3">
                              <div className="size-11 shrink-0 overflow-hidden rounded-lg bg-slate-100">
                                {a.featuredImageUrl && <img src={a.featuredImageUrl} alt="" className="size-full object-cover" />}
                              </div>
                              <div className="min-w-0">
                                <p className="max-w-md truncate font-medium text-slate-800 hover:text-brand-700">{a.finnishTitle ?? a.originalTitle ?? truncate(a.post.originalCaption, 60)}</p>
                                <p className="max-w-md truncate text-xs text-slate-400">{a.originalUrl ?? 'No URL'} {a.categories.length > 0 && `· ${a.categories.join(', ')}`}</p>
                              </div>
                            </Link>
                          </td>
                          <td className="table-cell">{a.hasOriginalContent ? <StatusBadge status="APPROVED" label="Added" /> : <StatusBadge status="NONE" label="Missing" />}</td>
                          <td className="table-cell"><StatusBadge status={a.usagePermission} /></td>
                          <td className="table-cell"><StatusBadge status={a.status} /></td>
                          <td className="table-cell whitespace-nowrap text-slate-500">{timeAgo(a.updatedAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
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
