import { ItemSeparator } from '@/relisten/components/item_separator';
import { RelistenText } from '@/relisten/components/relisten_text';
import { SectionHeader } from '@/relisten/components/section_header';
import { LiveArtistRow } from '@/relisten/pages/explore/live_artist_row';
import { LiveFeed } from '@/relisten/pages/explore/live_feed';
import { formatListeners } from '@/relisten/pages/explore/live_listeners';
import { useLiveListeners } from '@/relisten/pages/explore/use_live_listeners';
import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';
import { Fragment } from 'react';
import { ScrollView, View } from 'react-native';

/** Everyone listening now, by artist, then the tracks people just started. */
export default function LivePage() {
  const scrollProps = usePlayerBottomScrollViewProps({});
  const live = useLiveListeners();

  return (
    <ScrollView {...scrollProps}>
      {live && (
        <View className="items-center px-4 py-4">
          <RelistenText className="text-3xl font-bold">
            {formatListeners(live.listeners)} listening now
          </RelistenText>
          <RelistenText className="pt-1 text-center text-sm text-gray-400">
            Estimated from tracks played in the last {live.windowMinutes} minutes and their lengths.
          </RelistenText>
        </View>
      )}

      {live && live.artists.length > 0 && (
        <View>
          <SectionHeader title="Listeners by Artist" />
          {live.artists.map((artist, index) => (
            <Fragment key={artist.artist.uuid}>
              {index > 0 && <ItemSeparator />}
              <LiveArtistRow live={artist} />
            </Fragment>
          ))}
        </View>
      )}

      <SectionHeader title="Just Started" />
      <LiveFeed />
    </ScrollView>
  );
}
