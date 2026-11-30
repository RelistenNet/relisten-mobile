import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import { useRelistenApi } from '@/relisten/api/context';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { RowWithAction } from '@/relisten/components/row_with_action';
import { useArtists } from '@/relisten/realm/models/artist_repo';
import { usePushShowRespectingUserSettings } from '@/relisten/util/push_show';
import { View } from 'react-native';
import { sample } from 'remeda';

/** Opens a random show by a random artist, inside the Explore stack. */
export function RandomShowSection() {
  const artists = useArtists();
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
