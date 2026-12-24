import { sharedStatsigClient } from '@/relisten/events';
import type { FinderQuery } from '@/relisten/api/catalog/show_finder';

export function reportFinder(
  query: FinderQuery,
  result: 'success' | 'timeout' | 'error' | 'playlist_failure',
  ms?: number,
  missing?: number
) {
  sharedStatsigClient().logEvent({
    eventName: 'show_finder',
    value: ms,
    metadata: {
      type: query.long_jams ? 'discovery' : query.songs?.length ? 'songs' : 'browse',
      result,
      missing: String(missing ?? 0),
    },
  });
}
