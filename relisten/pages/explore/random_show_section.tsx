import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import { useRelistenApi } from '@/relisten/api/context';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { RowWithAction } from '@/relisten/components/row_with_action';
import { useArtists } from '@/relisten/realm/models/artist_repo';
import { NetworkBackedBehaviorFetchStrategy } from '@/relisten/realm/network_backed_behavior';
import { usePushShowRespectingUserSettings } from '@/relisten/util/push_show';
import { View } from 'react-native';
import { sample } from 'remeda';

/**
 * The artists already on the device are enough to pick from, so opening
 * Explore doesn't refresh the whole artist list; it downloads only when the
 * device has none.
 */
const ARTISTS_IF_MISSING = {
  fetchStrategy: NetworkBackedBehaviorFetchStrategy.NetworkOnlyIfLocalIsNotShowable,
};

/** Opens a random show by a random artist, inside the Explore stack. */
export function RandomShowSection() {
  const artists = useArtists(ARTISTS_IF_MISSING);
  const { apiClient } = useRelistenApi();
  const { pushShow } = usePushShowRespectingUserSettings();

  const playRandomShow = async () => {
    if (artists.data.length === 0) {
      return;
    }

    const randomArtist = sample([...artists.data], 1)[0]!;
    const randomShow = await apiClient.randomShow(randomArtist.uuid);

    if (randomShow.data) {
      pushShow({
        artist: randomArtist,
        showUuid: decodeUuidCatalogId(randomShow.data.id, 'show'),
      });
    }
  };

  return (
    <View className="p-4 pr-8">
      <RowWithAction title="Random Show" subtitle="A random show by any artist on Relisten.">
        <RelistenButton
          automaticLoadingIndicator
          asyncOnPress={playRandomShow}
          disabled={artists.data.length === 0}
        >
          Random Show
        </RelistenButton>
      </RowWithAction>
    </View>
  );
}
