import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { PageHeader, Spinner } from '@/components/ui';
import { get } from '@/services/api';
import type { WordPressSite } from '@/types';
import { WordPressSiteCard } from './WordPressSiteCard';

import { WP_SITE_KEY } from '@/lib/storageKeys';

/** WordPress login settings. Publishing itself happens during a collection run (Collect tab). */
export function WordPressPublishPage() {
  const sitesQuery = useQuery({ queryKey: ['wordpress', 'sites'], queryFn: () => get<WordPressSite[]>('/wordpress/sites') });
  const [siteId, setSiteId] = useState(() => localStorage.getItem(WP_SITE_KEY) ?? '');
  const sites = sitesQuery.data ?? [];
  const activeSite = sites.find((s) => s.id === siteId) ?? sites[0];

  return (
    <>
      <PageHeader
        title="WordPress"
        description="Log in to your WordPress site once. Then every collection run reads each post's news article, translates it, publishes it here and gives you the new link."
      />
      {sitesQuery.isLoading ? (
        <Spinner />
      ) : (
        <WordPressSiteCard
          sites={sites}
          siteId={activeSite?.id ?? ''}
          onSelect={(id) => {
            setSiteId(id);
            localStorage.setItem(WP_SITE_KEY, id);
          }}
        />
      )}
    </>
  );
}
