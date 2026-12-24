import { ListRow } from '@/relisten/components/list_row';
import { usePlaylistsEnabled } from '@/relisten/feature_gates/playlists_gate';
import { SubtitleText } from '@/relisten/components/row_subtitle';
import { SectionHeader } from '@/relisten/components/section_header';
import plur from 'plur';
import { useAccount, useAccountScope } from '@/relisten/accounts/account_context';
import { AccountEntryCard } from '@/relisten/accounts/ui/account_entry_card';
import { accountPath } from '@/relisten/accounts/ui/account_routes';
import { useAccountSyncSummary } from '@/relisten/accounts/ui/sync_status';
import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import Plur from '@/relisten/components/plur';
import { RelistenText } from '@/relisten/components/relisten_text';
import { SHOW_CARD_WIDTH, ShowCard } from '@/relisten/components/show_card';
import { DownloadedShowsList, LibraryShowsList } from '@/relisten/pages/library/library_shows_list';
import { useDownloadedMode } from '@/relisten/library/downloaded_mode';
import { DownloadedOnlyLinksContext } from '@/relisten/util/push_show';
import { MyPlaylistsSection } from '@/relisten/playlists/ui/my_playlists_section';
import { RewindLibraryRow } from '@/relisten/rewind/rewind_entry';
import { useHistoryRecentlyPlayedShows } from '@/relisten/realm/models/history/playback_history_entry_repo';
import {
  useFavoriteCatalogUuids,
  useRemainingDownloadsCount,
} from '@/relisten/realm/root_services';
import { logTabRootDebug } from '@/relisten/util/profile_logging';
import { useGroupSegment } from '@/relisten/util/routes';
import { Link, Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { TouchableOpacity, useWindowDimensions, View } from 'react-native';

/**
 * My Library answers what's mine (playlists, saved venues, and at the bottom
 * every saved show with the show list's filters) and what have I been
 * listening to. The download button in the header switches it to Downloaded
 * mode: only playlists and shows with downloaded tracks, which open with only
 * those tracks playable. The account is a header button rather than a row.
 */
export default function MyLibraryTabRootPage() {
  const playlistsEnabled = usePlaylistsEnabled();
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

  const [downloadedMode, toggleDownloadedMode] = useDownloadedMode();

  return (
    <DownloadedOnlyLinksContext.Provider value={downloadedMode}>
      <LibraryHeaderButtons downloadedMode={downloadedMode} onToggle={toggleDownloadedMode} />
      {downloadedMode ? (
        <DownloadedShowsList
          header={
            <View className="pt-2">
              <ActiveDownloads />
              {playlistsEnabled && <MyPlaylistsSection downloadedOnly />}
            </View>
          }
        />
      ) : (
        <LibraryShowsList
          header={
            <View className="pt-2">
              <AccountEntryCard />
              <ActiveDownloads />
              {playlistsEnabled && <MyPlaylistsSection />}
              <FavoriteVenues />
              <RecentListening />
            </View>
          }
        />
      )}
    </DownloadedOnlyLinksContext.Provider>
  );
}

/**
 * Downloaded mode, then the account. The download icon fills while Downloaded
 * mode is on. The account icon is outlined when signed out, filled when signed
 * in, and badged when sync needs attention.
 */
function LibraryHeaderButtons({
  downloadedMode,
  onToggle,
}: {
  downloadedMode: boolean;
  onToggle: () => void;
}) {
  const router = useRouter();
  const { status } = useAccount();
  const { isAuthenticated } = useAccountScope();
  const summary = useAccountSyncSummary();
  const signedIn = status === 'signedIn' && isAuthenticated;
  const needsAttention = signedIn && summary.state === 'needsAttention';

  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button
        accessibilityLabel={downloadedMode ? 'Show all of My Library' : 'Show downloaded only'}
        icon={downloadedMode ? nativeMenuIcons.downloadedModeOn : nativeMenuIcons.downloadedModeOff}
        onPress={onToggle}
      />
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

const RECENT_SHOWS = 4;

/**
 * The four shows played most recently. See All opens the full history, which
 * links to listening statistics.
 */
function RecentListening() {
  const recentlyPlayedShows = useHistoryRecentlyPlayedShows(RECENT_SHOWS);
  const [gridWidth, setGridWidth] = useState(0);
  const { fontScale } = useWindowDimensions();
  const cardWidth = Math.round(SHOW_CARD_WIDTH * fontScale);
  const columns = gridWidth >= RECENT_SHOWS * cardWidth ? RECENT_SHOWS : 2;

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

      <RewindLibraryRow />

      {recentlyPlayedShows.length === 0 ? (
        <SubtitleText className="px-4 py-3">Shows you play will show up here.</SubtitleText>
      ) : (
        <View
          className="mx-3 flex-row flex-wrap pt-2"
          onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}
        >
          {recentlyPlayedShows.map((show) => (
            <ShowCard
              show={show.show}
              key={show.show.uuid}
              sourceUuid={show.source.uuid}
              className="my-1"
              style={{ width: `${100 / columns}%` }}
            />
          ))}
        </View>
      )}
    </View>
  );
}
