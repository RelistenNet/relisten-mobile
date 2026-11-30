import { useRelistenApi } from '@/relisten/api/context';
import type { ShowSummaryResource } from '@/relisten/api/catalog/resources';
import Plur from '@/relisten/components/plur';
import { SectionHeader } from '@/relisten/components/section_header';
import { ExploreChip, ExploreShowCard } from '@/relisten/pages/explore/explore_show_card';
import { ExploreTray } from '@/relisten/pages/explore/explore_tray';
import { rankNewForYou } from '@/relisten/pages/explore/new_for_you_ranking';
import { useListenerArtistUuids } from '@/relisten/pages/explore/use_listener_artists';
import { useArtists } from '@/relisten/realm/models/artist_repo';
import { parseUuidTypedId } from '@/relisten/util/typed_uuid_id';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

const TRAY_SIZE = 15;
const DAYS = 7;
/** The server's cap. A large import can fill it before the week runs out. */
const CANDIDATES = 200;

const artistUuidOf = (show: ShowSummaryResource) => parseUuidTypedId(show.artist_id, 'artist');

/**
 * Recordings added this week, your artists first: favorites and the artists
 * you play most. Hidden until the request succeeds, and if it fails.
 *
 * A card opens the show's default recording. The response doesn't say which
 * recording is new, so for an old show with a new upload, the card may open
 * an older recording; that needs a server field to fix.
 */
export function NewForYouSection() {
  const recent = useRecentlyAddedShows();
  const listenerArtistUuids = useListenerArtistUuids();
  const artists = useArtists();

  const shown = useMemo(() => {
    const artistByUuid = new Map([...artists.data].map((artist) => [artist.uuid, artist]));
    // Cards need an artist from useArtists to open. That list hides
    // automatically created artists the listener hasn't favorited, so their
    // uploads, and any show with a malformed ID, are left out.
    const openable = recent.flatMap((show) => {
      const artist = artistByUuid.get(artistUuidOf(show) ?? '');
      const showUuid = parseUuidTypedId(show.id, 'show');
      return artist && showUuid ? [{ show, artist, showUuid }] : [];
    });

    return rankNewForYou(openable, (card) => card.artist.uuid, listenerArtistUuids, TRAY_SIZE);
  }, [recent, listenerArtistUuids, artists.data]);

  if (shown.length === 0) {
    return null;
  }

  return (
    <View>
      <SectionHeader title="New for You" />
      <ExploreTray>
        {shown.map(({ show, artist, showUuid }) => (
          <ExploreShowCard
            key={show.id}
            artist={artist}
            showUuid={showUuid}
            displayDate={show.display_date}
            venueName={show.imported_venue?.name ?? undefined}
            venueLocation={show.imported_venue?.location ?? undefined}
            chips={
              <>
                <ExploreChip>
                  <Plur word="tape" count={show.source_count} />
                </ExploreChip>
                {show.has_soundboard_source && <ExploreChip>SBD</ExploreChip>}
              </>
            }
          />
        ))}
      </ExploreTray>
    </View>
  );
}

/** One request per mount; the list changes over days, not minutes. */
function useRecentlyAddedShows(): ShowSummaryResource[] {
  const { apiClient } = useRelistenApi();
  const [shows, setShows] = useState<ShowSummaryResource[]>([]);

  useEffect(() => {
    let active = true;

    void apiClient.recentlyAddedShows(DAYS, CANDIDATES).then((response) => {
      if (active && response.data) {
        setShows(response.data);
      }
    });

    return () => {
      active = false;
    };
  }, [apiClient]);

  return shows;
}
