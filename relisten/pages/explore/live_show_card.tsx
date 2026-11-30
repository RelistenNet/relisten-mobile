import { ExploreChip, ExploreShowCard } from '@/relisten/pages/explore/explore_show_card';
import {
  formatListeners,
  formatTimesUsual,
  type LiveShow,
} from '@/relisten/pages/explore/live_listeners';
import { Artist } from '@/relisten/realm/models/artist';

/**
 * A show people are on now: the track they're hearing, how many are on this
 * show, and whether it was played on this date. Tapping it opens the show
 * scrolled to that track, without playing it.
 */
export function LiveShowCard({
  show,
  showArtist = true,
  showTimesUsual = false,
}: {
  show: LiveShow<Artist>;
  showArtist?: boolean;
  /** For deep cuts: how far above its usual plays the show is. */
  showTimesUsual?: boolean;
}) {
  return (
    <ExploreShowCard
      artist={show.artist}
      showUuid={show.showUuid}
      sourceUuid={show.sourceUuid}
      focusTrackUuid={show.nowPlaying?.trackUuid}
      displayDate={show.displayDate}
      showArtist={showArtist}
      venueName={show.venueName}
      venueLocation={show.venueLocation}
      nowPlaying={show.nowPlaying?.title}
      chips={
        <>
          <ExploreChip tone="live" icon="headphones">
            {formatListeners(show.listeners)} listening
          </ExploreChip>
          {showTimesUsual && <ExploreChip>{formatTimesUsual(show.timesUsual)}</ExploreChip>}
          {show.isOnThisDay && (
            <ExploreChip tone="highlight" icon="calendar-star">
              On this day
            </ExploreChip>
          )}
        </>
      }
    />
  );
}
