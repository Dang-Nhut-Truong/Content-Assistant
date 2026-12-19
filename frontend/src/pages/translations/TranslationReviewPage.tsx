import { Link, useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { FileText, MessageSquareText } from 'lucide-react';
import { PageHeader, QueryState, StatusBadge, Tabs, WorkflowBadge } from '@/components/ui';
import { TranslatorNotice } from '@/components/layout/TranslatorNotice';
import { get } from '@/services/api';
import type { PostDetail } from '@/types';
import { CaptionReview } from './CaptionReview';
import { ArticleReview } from './ArticleReview';

export function TranslationReviewPage() {
  const { postId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'article' ? 'article' : 'caption';
  const query = useQuery({ queryKey: ['post', postId], queryFn: () => get<PostDetail>(`/posts/${postId}`) });

  return (
    <QueryState query={query}>
      {(post) => (
        <>
          <PageHeader
            back={{ to: '/translations', label: 'Translation Manager' }}
            title={<span className="flex flex-wrap items-center gap-3">Translation review <WorkflowBadge status={post.status} /></span>}
            description={<>Post from {post.source?.name ?? 'unknown source'} · <Link className="text-brand-600 hover:underline" to={`/posts/${post.id}`}>open post</Link></>}
          />
          <div className="mb-4"><TranslatorNotice /></div>
          <div className="mb-5">
            <Tabs
              value={tab}
              onChange={(t) => setParams(t === 'caption' ? {} : { tab: t }, { replace: true })}
              tabs={[
                { value: 'caption', label: <span className="flex items-center gap-2"><MessageSquareText className="size-4" /> Caption <StatusBadge status={post.captionStatus} /></span> },
                { value: 'article', label: <span className="flex items-center gap-2"><FileText className="size-4" /> Article {post.article ? <StatusBadge status={post.article.status} /> : null}</span> },
              ]}
            />
          </div>
          {tab === 'caption' ? <CaptionReview post={post} /> : <ArticleReview post={post} />}
        </>
      )}
    </QueryState>
  );
}
