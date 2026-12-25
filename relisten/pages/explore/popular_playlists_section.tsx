import { useLocalPlaylistIds } from '@/relisten/playlists/playlist_hooks';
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
import { useFocusEffect } from 'expo-router';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

const SECTION_SIZE = 5;
/** The page the reorder runs over, so a match beyond the first five can still show. */
const CANDIDATES = 25;

const topArtistUuid = (playlist: PublicPlaylistCard) =>
  parseUuidTypedId(playlist.artist_ids?.[0], 'artist') ?? undefined;

/**
 * The most-played public playlists this month. Playlists whose top artist the
 * listener has favorited or played come first; the rest keep the server's
 * order. The section hides until the page loads; after a failure it tries
 * again the next time Explore is focused.
 */
export function PopularPlaylistsSection() {
  const playlists = usePopularPlaylists();
  const listenerArtistUuids = useListenerArtistUuids();
  const shown = useMemo(
    () => prioritizePlaylists(playlists, listenerArtistUuids, topArtistUuid, SECTION_SIZE),
    [playlists, listenerArtistUuids]
  );
  const localIds = useLocalPlaylistIds();
  const artistNames = useArtistNames(shown);

  if (shown.length === 0) {
    return null;
  }

  return (
    <View>
      <SectionHeader
        title="Playlists"
        seeAll={{
          pathname: '/relisten/tabs/(explore)/playlists/discover',
          params: { sort: 'plays' },
        }}
      />
      {shown.map((playlist, index) => (
        <Fragment key={playlist.playlist_id}>
          {index > 0 && <ItemSeparator />}
          <PublicPlaylistRow localIds={localIds} playlist={playlist} artistNames={artistNames} />
        </Fragment>
      ))}
    </View>
  );
}

/**
 * One anonymous page of public playlists by 30-day plays; empty until it loads
 * or if it fails. A failed request is retried when Explore is next focused,
 * since the tab root stays mounted for the whole session.
 */
function usePopularPlaylists(): PublicPlaylistCard[] {
  const api = useAccountsApiClient();
  const [playlists, setPlaylists] = useState<PublicPlaylistCard[]>([]);
  const [attempt, setAttempt] = useState(0);
  // A ref, not state: the focus callback must stay stable, or a failure while
  // focused would re-run it and retry immediately, in a loop.
  const failedRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      if (failedRef.current) {
        failedRef.current = false;
        setAttempt((count) => count + 1);
      }
    }, [])
  );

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
          if (!controller.signal.aborted) {
            failedRef.current = true;
          }
        }
      );

    return () => controller.abort();
  }, [api, attempt]);

  return playlists;
}
