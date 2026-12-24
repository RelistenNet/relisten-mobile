import type { Show } from '@/relisten/realm/models/show';
import type { RelistenTabGroupSegment } from '@/relisten/util/routes';
import type { Href } from 'expo-router';

/**
 * The page for a show's venue. A venue the catalog has normalized gets the
 * shared page, which lists every artist's shows there; otherwise the page
 * lists this artist's shows at the venue as imported.
 */
export function showVenueRoute(
  show: Show,
  groupSegment: RelistenTabGroupSegment
): Href | undefined {
  if (show.artistVenue) {
    return {
      pathname: `/relisten/tabs/${groupSegment}/venue/[venueId]/` as const,
      params: { venueId: show.artistVenue.venue.id },
    };
  }

  if (show.venueUuid) {
    return {
      pathname: `/relisten/tabs/${groupSegment}/[artistUuid]/venue/[venueUuid]/` as const,
      params: {
        artistUuid: show.artistUuid,
        venueUuid: show.venueUuid,
        venueKind: 'imported_venue',
      },
    };
  }

  return undefined;
}
