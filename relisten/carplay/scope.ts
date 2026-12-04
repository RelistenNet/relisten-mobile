import type { RelistenCarPlayContext } from '@/relisten/carplay/relisten_car_play_context';
import type { Artist } from '@/relisten/realm/models/artist';
import type { Year } from '@/relisten/realm/models/year';

export type CarPlayScope = 'browse' | 'offline' | 'library';

export const SCOPE_META: Record<CarPlayScope, { title: string; tabTitle: string }> = {
  browse: { title: 'Relisten', tabTitle: 'Browse' },
  offline: { title: 'Offline', tabTitle: 'Offline' },
  library: { title: 'My Library', tabTitle: 'Library' },
};

export function includeArtistForScope(
  ctx: Pick<RelistenCarPlayContext, 'libraryIndex'>,
  scope: CarPlayScope,
  artist: Artist
) {
  if (scope === 'offline') {
    return ctx.libraryIndex.artistHasOfflineTracks(artist.uuid);
  }

  if (scope === 'library') {
    return ctx.libraryIndex.artistIsInLibrary(artist.uuid);
  }

  // Favorites stay, even after leaving the browse list, so the favorites
  // section, Random Show and On This Day keep them.
  return artist.inBrowseList || ctx.libraryIndex.isFavorite('artist', artist.uuid);
}

export function includeYearForScope(
  ctx: Pick<RelistenCarPlayContext, 'libraryIndex'>,
  scope: CarPlayScope,
  year: Year
) {
  if (scope === 'offline') {
    return ctx.libraryIndex.yearHasOfflineTracks(year.uuid);
  }

  if (scope === 'library') {
    return ctx.libraryIndex.yearIsInLibrary(year.uuid);
  }

  return true;
}
