import { showDateRange } from '@/relisten/util/show_date';
import type {
  ShowSummaryResource,
  VenueNamePeriodResource,
} from '@/relisten/api/catalog/resources';
import type { Show } from '@/relisten/realm/models/show';
import type { NormalizedVenue } from '@/relisten/realm/models/catalog';

export function normalizedVenueLocation(
  venue?: { city?: string | null; region?: string | null; country?: string | null } | null
) {
  return [venue?.city, venue?.region, venue?.country].filter(Boolean).join(', ');
}

export function normalizedVenueAliases(venue?: { names: Iterable<{ name: string }> } | null) {
  return venue ? [...venue.names].map((name) => name.name).join(' ') : '';
}

// One name must cover every possible concert date. valid_to is exclusive.
export function venueNameOn(
  date: string,
  name: string,
  periods?: VenueNamePeriodResource[] | NormalizedVenue['namePeriods']
) {
  if (!periods?.length) return name;
  const range = showDateRange(date);
  if (!range) return name;

  for (const { name: label, valid_from, valid_to } of periods) {
    if ((!valid_from || valid_from <= range.first) && (!valid_to || range.last < valid_to)) {
      return label;
    }
  }
  return name;
}

export function showVenueName(show: Show | ShowSummaryResource): string | undefined {
  if ('display_date' in show) {
    const venue = show.artist_venue?.venue;
    return venue
      ? venueNameOn(show.display_date, venue.name, venue.name_periods)
      : (show.imported_venue?.name ?? undefined);
  }
  const venue = show.artistVenue?.venue;
  return venue ? venueNameOn(show.displayDate, venue.name, venue.namePeriods) : show.venue?.name;
}

export function showVenueLocation(show: Show | ShowSummaryResource): string {
  if ('display_date' in show) {
    return show.imported_venue?.location ?? normalizedVenueLocation(show.artist_venue?.venue);
  }
  return show.venue?.location ?? normalizedVenueLocation(show.artistVenue?.venue);
}

/** Venue and city, as show rows print them. */
export function showVenueLabel(show: Show, separator = ', '): string {
  return [showVenueName(show), showVenueLocation(show)].filter(Boolean).join(separator);
}
