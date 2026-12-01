import { SectionHeader } from '@/relisten/components/section_header';
import { ShowCardLoader } from '@/relisten/components/show_card';
import { ExploreChip, ExploreShowCardFooter } from '@/relisten/pages/explore/explore_show_card';
import { ExploreTray } from '@/relisten/pages/explore/explore_tray';
import {
  capPerArtist,
  formatListeners,
  spokenListeners,
} from '@/relisten/pages/explore/live_listeners';
import { RelistenText } from '@/relisten/components/relisten_text';
import { LiveShowCard } from '@/relisten/pages/explore/live_show_card';
import type { LiveListenersState } from '@/relisten/pages/explore/use_live_listeners';
import type { ComponentProps } from 'react';
import { View } from 'react-native';

const TRAY_SIZE = 10;
/** The summary allows 10 per artist for the Live screen; these trays mix artists. */
const MAX_PER_ARTIST = 4;
const LOADING_CARDS = 3;

/**
 * The shows people are on right now, across artists. The header carries the
 * total; each card carries only its own show's count.
 */
export function LiveSection({ live, loading }: LiveListenersState) {
  const seeAll = { pathname: '/relisten/tabs/(explore)/live' } as const;

  if (loading) {
    return <PlaceholderSection title="Live" seeAll={seeAll} seeAllLabel="See all live shows" />;
  }

  if (!live || live.shows.length === 0) {
    return null;
  }

  return (
    <View>
      <SectionHeader seeAll={seeAll} seeAllLabel="See all live shows">
        <RelistenText
          accessibilityRole="header"
          accessibilityLabel={`Live, ${spokenListeners(live.listeners)}`}
          className="text-m font-bold"
        >
          Live{'  '}
          <RelistenText className="text-m font-normal text-gray-300">
            {formatListeners(live.listeners)} listening
          </RelistenText>
        </RelistenText>
      </SectionHeader>
      <ExploreTray>
        {capPerArtist(live.shows, MAX_PER_ARTIST)
          .slice(0, TRAY_SIZE)
          .map((show) => (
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
export function DeepCutsSection({ live, loading }: LiveListenersState) {
  if (loading) {
    return <PlaceholderSection title="Deep Cuts" />;
  }

  if (!live || live.deepCuts.length === 0) {
    return null;
  }

  return (
    <View>
      <SectionHeader title="Deep Cuts" />
      <ExploreTray>
        {capPerArtist(live.deepCuts, MAX_PER_ARTIST).map((show) => (
          <LiveShowCard key={show.sourceUuid} show={show} showTimesUsual />
        ))}
      </ExploreTray>
    </View>
  );
}

/**
 * The section's header over a tray of loading cards, enough to fill the
 * screen's width. Each loader takes a live card's footer so the section keeps
 * its height when the cards arrive.
 */
function PlaceholderSection(
  props: Pick<ComponentProps<typeof SectionHeader>, 'title' | 'seeAll' | 'seeAllLabel'>
) {
  return (
    <View>
      <SectionHeader {...props} />
      <ExploreTray>
        {Array.from({ length: LOADING_CARDS }, (_, index) => (
          <ShowCardLoader
            key={index}
            showArtist
            showVenue
            footerRows={2}
            footer={
              <ExploreShowCardFooter
                nowPlaying="Track loading"
                chips={
                  <ExploreChip tone="live" icon="headphones">
                    ~0
                  </ExploreChip>
                }
              />
            }
          />
        ))}
      </ExploreTray>
    </View>
  );
}
