import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { History, Image as ImageIcon, Link2 } from 'lucide-react';
import { Card, EmptyState, PageHeader, Pagination, QueryState, SearchInput } from '@/components/ui';
import { useUrlState } from '@/hooks/useUrlState';
import { get } from '@/services/api';
import type { Paged, PostListItem } from '@/types';

/** First non-empty line of a caption, used as the post's title. */
const titleOf = (text: string | null | undefined) =>
  (text ?? '').split('\n').map((l) => l.trim()).find(Boolean) ?? '(no caption)';

const dateTimeLabel = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** Everything collected, newest first, as a compact list. Each entry opens the post (caption, images, link). */
export function CollectedHistoryPage() {
  const [f, setF] = useUrlState({ search: '', page: '1' });
  const query = useQuery({
    queryKey: ['posts', 'history', f],
    queryFn: () => get<Paged<PostListItem>>('/posts', { search: f.search || undefined, page: f.page, pageSize: 30 }),
    placeholderData: (prev) => prev,
  });

  return (
    <>
      <PageHeader title="Collected history" description="Every post collected so far, newest first. Open one to see its caption, images and article link." />
      <Card>
        <div className="border-b border-slate-100 p-4">
          <SearchInput value={f.search} onChange={(search) => setF({ search })} placeholder="Search captions, URL…" />
        </div>
        <QueryState query={query}>
          {(data) =>
            data.items.length === 0 ? (
              <EmptyState
                icon={<History className="size-6" />}
                title={f.search ? 'Nothing matches your search' : 'Nothing collected yet'}
                description={f.search ? 'Try other words.' : 'Posts you collect appear here.'}
              />
            ) : (
              <>
                <ul className="divide-y divide-slate-100">
                  {data.items.map((p) => (
                    <li key={p.id}>
                      <HistoryRow post={p} />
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

function HistoryRow({ post: p }: { post: PostListItem }) {
  const translated = p.translatedCaption ? titleOf(p.translatedCaption) : null;
  const original = titleOf(p.originalCaption);
  return (
    <Link to={`/posts/${p.id}`} className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-slate-50">
      <div className="size-12 shrink-0 overflow-hidden rounded-lg bg-slate-100">
        {p.thumbnail ? <img src={p.thumbnail} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon className="m-3.5 size-5 text-slate-300" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-slate-800">{translated ?? original}</p>
        <p className="flex items-center gap-3 truncate text-xs text-slate-400">
          {translated && <span className="truncate">{original}</span>}
          {p.articleUrl && <span className="inline-flex shrink-0 items-center gap-1 text-brand-600"><Link2 className="size-3" />{hostOf(p.articleUrl)}</span>}
        </p>
      </div>
      <time dateTime={p.collectedAt} className="shrink-0 whitespace-nowrap text-xs text-slate-500">{dateTimeLabel(p.collectedAt)}</time>
    </Link>
  );
}
