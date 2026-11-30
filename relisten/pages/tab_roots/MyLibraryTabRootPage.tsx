import { ListRow } from '@/relisten/components/list_row';
import { SubtitleText } from '@/relisten/components/row_subtitle';
import { SectionHeader } from '@/relisten/components/section_header';
import { Show } from '@/relisten/realm/models/show';
import plur from 'plur';
import { useAccount, useAccountScope } from '@/relisten/accounts/account_context';
import { AccountEntryCard } from '@/relisten/accounts/ui/account_entry_card';
import { accountPath } from '@/relisten/accounts/ui/account_routes';
import { useAccountSyncSummary } from '@/relisten/accounts/ui/sync_status';
import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import Plur from '@/relisten/components/plur';
import { RelistenText } from '@/relisten/components/relisten_text';
import { ShowCard } from '@/relisten/components/show_card';
import { LibraryShowsList } from '@/relisten/pages/library/library_shows_list';
import { MyPlaylistsSection } from '@/relisten/playlists/ui/my_playlists_section';
import { useDownloadedShows } from '@/relisten/realm/models/artist_repo';
import { useHistoryRecentlyPlayedShows } from '@/relisten/realm/models/history/playback_history_entry_repo';
import {
  useFavoriteCatalogUuids,
  useRemainingDownloadsCount,
} from '@/relisten/realm/root_services';
import { logTabRootDebug } from '@/relisten/util/profile_logging';
import { useGroupSegment } from '@/relisten/util/routes';
import { Link, Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { TouchableOpacity, View } from 'react-native';

/**
 * My Library answers three questions: what's mine (playlists, saved venues,
 * and at the bottom every saved show with the show list's filters), what's on
 * this device, and what have I been listening to. The account is a button in
 * the header rather than a row in the content.
 */
export default function MyLibraryTabRootPage() {
  useEffect(() => {
    logTabRootDebug('myLibrary.page mount');
    return () => logTabRootDebug('myLibrary.page unmount');
  }, []);
  useFocusEffect(
    useCallback(() => {
      logTabRootDebug('myLibrary.page focus');
      return () => logTabRootDebug('myLibrary.page blur');
    }, [])
  );

  return (
    <>
      <AccountHeaderButton />
      <LibraryShowsList
        header={
          <View className="pt-2">
            <AccountEntryCard />
            <ActiveDownloads />
            <MyPlaylistsSection />
            <FavoriteVenues />
            <Downloads />
            <RecentListening />
          </View>
        }
      />
    </>
  );
}

/** Outlined when signed out, filled when signed in, badged when sync needs attention. */
function AccountHeaderButton() {
  const router = useRouter();
  const { status } = useAccount();
  const { isAuthenticated } = useAccountScope();
  const summary = useAccountSyncSummary();
  const signedIn = status === 'signedIn' && isAuthenticated;
  const needsAttention = signedIn && summary.state === 'needsAttention';

  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button
        accessibilityLabel={
          needsAttention ? 'Account, needs attention' : signedIn ? 'Account' : 'Sign in'
        }
        icon={
          needsAttention
            ? nativeMenuIcons.accountNeedsAttention
            : signedIn
              ? nativeMenuIcons.accountSignedIn
              : nativeMenuIcons.account
        }
        onPress={() => router.push(accountPath('(myLibrary)'))}
      />
    </Stack.Toolbar>
  );
}

function ActiveDownloads() {
  const groupSegment = useGroupSegment();
  const downloadsCount = useRemainingDownloadsCount();

  if (downloadsCount === 0) {
    return null;
  }
  return (
    <Link href={{ pathname: `/relisten/tabs/${groupSegment}/downloading` }} asChild>
      <TouchableOpacity className="mb-4 bg-relisten-blue-700 px-4 py-4">
        <RelistenText className="text-center font-bold">
          <Plur count={downloadsCount} word="track" /> downloading&nbsp;›
        </RelistenText>
      </TouchableOpacity>
    </Link>
  );
}

/** Saved venues, shown only once there is one. Saved shows are the list below. */
function FavoriteVenues() {
  const venues = useFavoriteCatalogUuids('venue');

  if (venues.size === 0) {
    return null;
  }

  return (
    <View>
      <SectionHeader title="Favorites" />
      <Link href={{ pathname: '/relisten/tabs/(myLibrary)/venues' }} asChild>
        <ListRow title="Venues" subtitle={`${venues.size} ${plur('venue', venues.size)}`} />
      </Link>
    </View>
  );
}

/** Everything downloaded to this device: artists first, then each artist's shows. */
function Downloads() {
  const shows = useDownloadedShows();

  return (
    <View>
      <SectionHeader title="Downloads" />
      <Link href={{ pathname: '/relisten/tabs/(myLibrary)/downloaded' }} asChild>
        <ListRow title="Shows" subtitle={showAndArtistCount(shows)} />
      </Link>
    </View>
  );
}

/** "12 shows · 3 artists", or "0 shows" when there are none. */
function showAndArtistCount(shows: Iterable<Show>) {
  const showList = [...shows];
  const artistCount = new Set(showList.map((show) => show.artistUuid)).size;

  return [
    `${showList.length} ${plur('show', showList.length)}`,
    artistCount > 0 ? `${artistCount} ${plur('artist', artistCount)}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

const RECENT_SHOWS = 4;

/**
 * The four shows played most recently. See All opens the full history, which
 * links to listening statistics.
 */
function RecentListening() {
  const recentlyPlayedShows = useHistoryRecentlyPlayedShows(RECENT_SHOWS);

  return (
    <View>
      <SectionHeader
        title="Recent Listening"
        seeAll={
          recentlyPlayedShows.length > 0
            ? { pathname: '/relisten/tabs/(myLibrary)/history/tracks' }
            : undefined
        }
      />

      {recentlyPlayedShows.length === 0 ? (
        <SubtitleText className="px-4 py-3">Shows you play will show up here.</SubtitleText>
      ) : (
        <View className="w-full flex-row flex-wrap px-2 pt-2">
          {recentlyPlayedShows.map((show) => (
            <ShowCard
              show={show.show}
              key={show.show.uuid}
              sourceUuid={show.source.uuid}
              className="my-1 shrink basis-1/2"
            />
          ))}
        </View>
      )}
    </View>
  );
}
