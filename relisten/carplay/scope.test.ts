import { describe, expect, it } from 'vitest';
import type { RelistenCarPlayContext } from '@/relisten/carplay/relisten_car_play_context';
import type { Artist } from '@/relisten/realm/models/artist';
import { includeArtistForScope } from './scope';

function context(favorites: string[]) {
  return {
    libraryIndex: { isFavorite: (_kind: string, uuid: string) => favorites.includes(uuid) },
  } as unknown as Pick<RelistenCarPlayContext, 'libraryIndex'>;
}

function artist(uuid: string, inBrowseList: boolean) {
  return { uuid, inBrowseList, featured: 2 } as Artist;
}

describe('CarPlay browse', () => {
  it('shows a listed auto-created artist', () => {
    expect(includeArtistForScope(context([]), 'browse', artist('listed', true))).toBe(true);
  });

  it('keeps a favorite that left the browse list and drops other artists outside it', () => {
    const ctx = context(['favorite']);

    expect(includeArtistForScope(ctx, 'browse', artist('favorite', false))).toBe(true);
    expect(includeArtistForScope(ctx, 'browse', artist('search-only', false))).toBe(false);
  });
});
