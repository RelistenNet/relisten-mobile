import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import { useRelistenApi } from '@/relisten/api/context';
import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import { showToast } from '@/relisten/components/toast';
import { Artist } from '@/relisten/realm/models/artist';
import { useArtists } from '@/relisten/realm/models/artist_repo';
import { NetworkBackedBehaviorFetchStrategy } from '@/relisten/realm/network_backed_behavior';
import { useListenerArtistUuids } from '@/relisten/pages/explore/use_listener_artists';
import { usePushShowRespectingUserSettings } from '@/relisten/util/push_show';
import { Stack } from 'expo-router';
import { sample } from 'remeda';

/**
 * The artists already on the device are enough to pick from, so opening
 * Explore doesn't refresh the whole artist list; it downloads only when the
 * device has none.
 */
const ARTISTS_IF_MISSING = {
  fetchStrategy: NetworkBackedBehaviorFetchStrategy.NetworkOnlyIfLocalIsNotShowable,
};

/** How many artist names the favorites item lists before summarizing the rest. */
const NAMED_FAVORITES = 3;

/**
 * A dice button in Explore's navigation bar. It opens a random show by any
 * artist or by a favorite one, inside the Explore stack. Favorites include
 * the artists played most, as the Artists tab suggests, so a listener who
 * never tapped a heart still gets their artists; the subtitle names them.
 */
export function RandomShowMenu() {
  const artists = useArtists(ARTISTS_IF_MISSING);
  const favoriteArtistUuids = useListenerArtistUuids();
  const { apiClient } = useRelistenApi();
  const { pushShow } = usePushShowRespectingUserSettings();

  const allArtists = [...artists.data];
  const favoriteArtists = allArtists.filter((artist) => favoriteArtistUuids.has(artist.uuid));
  const favoritesSubtitle =
    favoriteArtists.length === 0
      ? 'Favorite an artist first'
      : favoriteArtistNames(favoriteArtists);

  const openRandomShow = async (from: Artist[]) => {
    const artist = sample(from, 1)[0];
    if (!artist) {
      return;
    }

    const randomShow = await apiClient.randomShow(artist.uuid);

    if (randomShow.data) {
      pushShow({ artist, showUuid: decodeUuidCatalogId(randomShow.data.id, 'show') });
    } else {
      showToast('Couldn’t find a random show. Try again.');
    }
  };

  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Menu accessibilityLabel="Random show" icon={nativeMenuIcons.randomShow}>
        <Stack.Toolbar.MenuAction
          disabled={allArtists.length === 0}
          onPress={() => void openRandomShow(allArtists)}
        >
          Random Show by Any Artist
        </Stack.Toolbar.MenuAction>
        <Stack.Toolbar.MenuAction
          disabled={favoriteArtists.length === 0}
          subtitle={favoritesSubtitle}
          onPress={() => void openRandomShow(favoriteArtists)}
        >
          Random Show by a Favorite
        </Stack.Toolbar.MenuAction>
      </Stack.Toolbar.Menu>
    </Stack.Toolbar>
  );
}

/** "Phish, Goose, Billy Strings + 2 more" */
function favoriteArtistNames(artists: Artist[]) {
  const names = artists
    .slice(0, NAMED_FAVORITES)
    .map((artist) => artist.name)
    .join(', ');
  const rest = artists.length - NAMED_FAVORITES;

  return rest > 0 ? `${names} + ${rest} more` : names;
}
