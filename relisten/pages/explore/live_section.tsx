import { ItemSeparator } from '@/relisten/components/item_separator';
import { RelistenText } from '@/relisten/components/relisten_text';
import { ExploreSectionHeader } from '@/relisten/pages/explore/explore_section_header';
import { LiveArtistRow } from '@/relisten/pages/explore/live_artist_row';
import { formatListeners } from '@/relisten/pages/explore/live_listeners';
import { useLiveListeners } from '@/relisten/pages/explore/use_live_listeners';
import { Fragment } from 'react';
import { View } from 'react-native';

const TOP_ARTISTS = 3;

/** How many people are listening now, and the three artists with the most. */
export function LiveSection() {
  const live = useLiveListeners();

  if (!live || live.artists.length === 0) {
    return null;
  }

  return (
    <View>
      <ExploreSectionHeader title="Live" seeAll={{ pathname: '/relisten/tabs/(explore)/live' }} />
      <RelistenText className="px-4 pt-3 text-gray-400">
        {formatListeners(live.listeners)} listening now
      </RelistenText>
      {live.artists.slice(0, TOP_ARTISTS).map((artist, index) => (
        <Fragment key={artist.artist.uuid}>
          {index > 0 && <ItemSeparator />}
          <LiveArtistRow live={artist} />
        </Fragment>
      ))}
    </View>
  );
}
