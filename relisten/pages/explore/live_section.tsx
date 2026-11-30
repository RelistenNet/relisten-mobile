import { SectionHeader } from '@/relisten/components/section_header';
import { ExploreTray } from '@/relisten/pages/explore/explore_tray';
import { formatListeners, type LiveListeners } from '@/relisten/pages/explore/live_listeners';
import { LiveShowCard } from '@/relisten/pages/explore/live_show_card';
import { Artist } from '@/relisten/realm/models/artist';
import { View } from 'react-native';

const TRAY_SIZE = 10;

/**
 * The shows people are on right now, across artists. The header carries the
 * total; each card carries only its own show's count.
 */
export function LiveSection({ live }: { live: LiveListeners<Artist> | undefined }) {
  if (!live || live.shows.length === 0) {
    return null;
  }

  return (
    <View>
      <SectionHeader
        title={`Live · ${formatListeners(live.listeners)} listening`}
        seeAll={{ pathname: '/relisten/tabs/(explore)/live' }}
      />
      <ExploreTray>
        {live.shows.slice(0, TRAY_SIZE).map((show) => (
          <LiveShowCard key={show.sourceUuid} show={show} />
        ))}
      </ExploreTray>
    </View>
  );
}

/**
 * Shows people are on now that usually get few plays, furthest above their
 * usual rate first. They come from the same summary as Live.
 */
export function DeepCutsSection({ live }: { live: LiveListeners<Artist> | undefined }) {
  if (!live || live.deepCuts.length === 0) {
    return null;
  }

  return (
    <View>
      <SectionHeader title="Deep Cuts" />
      <ExploreTray>
        {live.deepCuts.map((show) => (
          <LiveShowCard key={show.sourceUuid} show={show} showTimesUsual />
        ))}
      </ExploreTray>
    </View>
  );
}
