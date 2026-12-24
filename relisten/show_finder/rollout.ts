import { catalogApiBase } from '@/relisten/api/catalog_config';
import { sharedStatsigClient } from '@/relisten/events';
import type { Artist } from '@/relisten/realm/models/artist';
import type { FinderQuery } from '@/relisten/api/catalog/show_finder';

// Local development has its own backfilled catalog. Production must explicitly
// allow an artist slug (or "*") after its first successful build.
export function finderRollout(artist: Artist) {
  const local = __DEV__ && /^http:\/\/(localhost|127\.0\.0\.1):/.test(catalogApiBase());
  const config = sharedStatsigClient().getDynamicConfig('show_finder');
  const artists = config.get('artists', [] as string[]);
  return {
    enabled:
      artist.features().normalization &&
      (local || artists.includes('*') || artists.includes(artist.slug)),
    discovery: local || config.get('discovery', false),
    playlists: local || config.get('playlists', false),
  };
}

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
