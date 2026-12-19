import { useSearchParams } from 'react-router';
import { PageHeader } from '@/components/ui';
import { AutoCollectPanel } from './AutoCollectPanel';

/** Collect the newest posts of a Facebook Page with the FCA Collector extension. */
export function CollectPostPage() {
  const [params] = useSearchParams();
  return (
    <>
      <PageHeader title="Collect posts" back={{ to: '/posts', label: 'Collected posts' }} />
      <AutoCollectPanel initialPageUrl={params.get('page') ?? ''} />
    </>
  );
}
