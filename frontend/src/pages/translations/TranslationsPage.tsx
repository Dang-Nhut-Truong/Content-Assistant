import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Languages } from 'lucide-react';
import { Button, Card, EmptyState, PageHeader, Pagination, QueryState, SearchInput, StatusBadge, Tabs } from '@/components/ui';
import { TranslatorNotice } from '@/components/layout/TranslatorNotice';
import { useUrlState } from '@/hooks/useUrlState';
import { languageName, timeAgo, truncate } from '@/lib/format';
import { get } from '@/services/api';
import type { ArticleStatus, CaptionStatus, Paged } from '@/types';

interface QueueItem {
  id: string;
  originalCaption: string;
  originalLanguage: string;
  finalCaption: string | null;
  captionStatus: CaptionStatus;
  updatedAt: string;
  source: { name: string } | null;
  article: { id: string; status: ArticleStatus; originalTitle: string | null; finnishTitle: string | null; hasContent: boolean } | null;
  _count: { translations: number };
}

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'caption_pending', label: 'Caption to translate' },
  { value: 'caption_review', label: 'Caption to review' },
  { value: 'article_pending', label: 'Article to translate' },
  { value: 'article_review', label: 'Article to review' },
  { value: 'failed', label: 'Failed' },
  { value: 'approved', label: 'Approved' },
] as const;

export function TranslationsPage() {
  const [f, setF] = useUrlState({ filter: 'caption_pending', search: '', page: '1' });
  const query = useQuery({
    queryKey: ['translation-queue', f],
    queryFn: () => get<Paged<QueueItem>>('/translations/queue', { filter: f.filter, search: f.search || undefined, page: f.page }),
    placeholderData: (prev) => prev,
  });

  return (
    <>
      <PageHeader title="Translation Manager" description="Translate captions and articles into Finnish, then review and approve them" />
      <div className="mb-4"><TranslatorNotice /></div>
      <Card>
        <div className="px-4 pt-2"><Tabs tabs={FILTERS.map((t) => ({ ...t }))} value={f.filter as (typeof FILTERS)[number]['value']} onChange={(filter) => setF({ filter })} /></div>
        <div className="border-b border-slate-100 p-4"><SearchInput value={f.search} onChange={(search) => setF({ search })} placeholder="Search captions…" /></div>
        <QueryState query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <EmptyState icon={<Languages className="size-6" />} title="Nothing here" description="No posts match this filter." />
            ) : (
              <>
                <ul className="divide-y divide-slate-100">
                  {data.items.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-4 px-4 py-3 hover:bg-slate-50">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-800">{truncate(p.originalCaption, 110)}</p>
                        {p.finalCaption && <p className="truncate text-sm text-emerald-700">🇫🇮 {truncate(p.finalCaption, 110)}</p>}
                        <p className="mt-0.5 text-xs text-slate-400">
                          {p.source?.name ?? 'No source'} · {languageName(p.originalLanguage)} · {p._count.translations} version(s) · {timeAgo(p.updatedAt)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-slate-400">Caption</span>
                        <StatusBadge status={p.captionStatus} />
                        <span className="ml-2 text-slate-400">Article</span>
                        {p.article ? <StatusBadge status={p.article.status} /> : <span className="text-slate-400">—</span>}
                      </div>
                      <Link to={`/translations/${p.id}${f.filter.startsWith('article') ? '?tab=article' : ''}`}>
                        <Button size="sm" variant="secondary">Open</Button>
                      </Link>
                    </li>
                  ))}
                </ul>
                <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onChange={(page) => setF({ page: String(page) })} />
              </>
            )
          }
        </QueryState>
      </Card>
    </>
  );
}
