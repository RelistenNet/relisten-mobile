import { useAccountsApiClient } from '@/relisten/accounts/account_context';
import { ItemSeparator } from '@/relisten/components/item_separator';
import { SectionHeader } from '@/relisten/components/section_header';
import { prioritizePlaylists } from '@/relisten/pages/explore/playlist_priority';
import {
  PublicPlaylistRow,
  useArtistNames,
  publicPlaylistsPath,
  type PublicPlaylistCard,
  type PublicPlaylistPage,
} from '@/relisten/playlists/public_playlists';
import { useListenerArtistUuids } from '@/relisten/pages/explore/use_listener_artists';
import { parseUuidTypedId } from '@/relisten/util/typed_uuid_id';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

const SECTION_SIZE = 5;
/** The page the reorder runs over, so a match beyond the first five can still show. */
const CANDIDATES = 25;

const topArtistUuid = (playlist: PublicPlaylistCard) =>
  parseUuidTypedId(playlist.artist_ids?.[0], 'artist') ?? undefined;

/**
 * The most-played public playlists this month. Playlists whose top artist the
 * listener has favorited or played come first; the rest keep the server's
 * order. The section hides until the page loads, and stays hidden if it fails.
 */
export function PopularPlaylistsSection() {
  const playlists = usePopularPlaylists();
  const listenerArtistUuids = useListenerArtistUuids();
  const artistNames = useArtistNames();

  const shown = useMemo(
    () => prioritizePlaylists(playlists, listenerArtistUuids, topArtistUuid, SECTION_SIZE),
    [playlists, listenerArtistUuids]
  );

  if (shown.length === 0) {
    return null;
  }

  return (
    <View>
      <SectionHeader
        title="Playlists"
        seeAll={{ pathname: '/relisten/tabs/(explore)/playlists/discover' }}
      />
      {shown.map((playlist, index) => (
        <Fragment key={playlist.playlist_id}>
          {index > 0 && <ItemSeparator />}
          <PublicPlaylistRow playlist={playlist} artistNames={artistNames} />
        </Fragment>
      ))}
    </View>
  );
}

/** One anonymous page of public playlists by 30-day plays; empty until it loads or if it fails. */
function usePopularPlaylists(): PublicPlaylistCard[] {
  const api = useAccountsApiClient();
  const [playlists, setPlaylists] = useState<PublicPlaylistCard[]>([]);

  useEffect(() => {
    const controller = new AbortController();

    api
      .requestAnonymously<PublicPlaylistPage>(publicPlaylistsPath('plays', { limit: CANDIDATES }), {
        signal: controller.signal,
      })
      .then(
        (page) => {
          if (!controller.signal.aborted) {
            setPlaylists(page.playlists);
          }
        },
        () => {
          // Explore sections hide on failure; Discover Playlists shows the retry.
        }
      );

    return () => controller.abort();
  }, [api]);

  return playlists;
}
