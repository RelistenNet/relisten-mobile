import { CatalogLink } from './catalog_link';
import CollectionLink from './collection_link';
import type { WebRoute } from './web_route';
import { Redirect } from 'expo-router';
import { WebRewriteLoader } from '@/relisten/components/web_rewrite_loader';
import { useArtistBySlug } from '@/relisten/realm/models/artist_repo';
import { useYears } from '@/relisten/realm/models/year_repo';

export default function ArtistLink({
  slug,
  year,
  section,
  detail,
}: Extract<WebRoute, { kind: 'artist' }>) {
  const artist = useArtistBySlug(slug);

  if (!artist.data) {
    // Bare slugs are shared. As on web, an artist wins a name collision.
    if (!section && !artist.isNetworkLoading && !artist.errors) {
      return <CollectionLink slug={slug} year={year} />;
    }
    return (
      <WebRewriteLoader
        unavailable={artist.isNetworkLoading ? undefined : 'Artist unavailable'}
        retry={() => artist.refresh()}
      />
    );
  }

  const artistUuid = artist.data.uuid;
  if (detail && (section === 'songs' || section === 'venues' || section === 'tours')) {
    return <CatalogLink section={section} artistUuid={artistUuid} slug={detail} />;
  }
  if (section === 'today-in-history' || section === 'playlists') {
    return (
      <Redirect
        withAnchor
        href={{
          pathname:
            section === 'playlists'
              ? '/relisten/tabs/(explore)/playlists/discover'
              : '/relisten/tabs/(explore)/today',
          params: { artistUuid, artistName: artist.data.name },
        }}
      />
    );
  }
  if (section === 'recently-added') {
    return (
      <Redirect
        withAnchor
        href={{
          pathname: '/relisten/tabs/(artists)/[artistUuid]/recent',
          params: { artistUuid, tab: 'added' },
        }}
      />
    );
  }
  if (year) return <ArtistYear artistUuid={artistUuid} year={year} />;

  return (
    <Redirect
      withAnchor
      href={{
        pathname: `/relisten/tabs/(artists)/[artistUuid]/${section ?? ''}`,
        params: { artistUuid },
      }}
    />
  );
}

function ArtistYear({ artistUuid, year }: { artistUuid: string; year: string }) {
  const years = useYears(artistUuid);
  const match = years.data.find((row) => row.year === year);
  if (!match) {
    return (
      <WebRewriteLoader
        unavailable={years.isNetworkLoading ? undefined : 'Year unavailable'}
        retry={() => years.refresh()}
      />
    );
  }

  return (
    <Redirect
      withAnchor
      href={{
        pathname: '/relisten/tabs/(artists)/[artistUuid]/year/[yearUuid]/',
        params: { artistUuid, yearUuid: match.uuid },
      }}
    />
  );
}
