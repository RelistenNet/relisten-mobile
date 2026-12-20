import type { CollectionSummary } from '@/relisten/api/catalog/resources';
import type { Artist } from '@/relisten/realm/models/artist';
import type { PlaybackHistoryEntry } from '@/relisten/realm/models/history/playback_history_entry';
import type { Playlist } from '@/relisten/realm/models/playlists/playlist';
import type { Show } from '@/relisten/realm/models/show';
import type { SourceTrack } from '@/relisten/realm/models/source_track';
import type { LocalSearchResults } from './search_local';
import type { SearchPresentation } from './search_presentation';
import type { SearchCatalogRow, SearchPlaylistCard, SearchScope } from './search_types';

/**
 * One line of a search results list. Both surfaces render the same items and
 * differ only in what a tap does and what sits at the end of a row.
 */
export type SearchListItem =
  | { type: 'header'; key: string; title: string; scope?: SearchScope }
  | { type: 'collection'; key: string; collection: CollectionSummary }
  | { type: 'row'; key: string; row: SearchCatalogRow }
  | { type: 'playlist'; key: string; card: SearchPlaylistCard }
  | { type: 'message'; key: string; text: string; retry?: boolean }
  | { type: 'loading'; key: string }
  | { type: 'local-artist'; key: string; artist: Artist }
  | { type: 'local-show'; key: string; show: Show }
  | { type: 'local-track'; key: string; track: SourceTrack }
  | { type: 'local-playlist'; key: string; playlist: Playlist }
  | { type: 'recent'; key: string; entry: PlaybackHistoryEntry };

/**
 * The whole list for a search screen's current state: Recently Played before
 * any text, the server's rows, or On this device above them when the catalog
 * can't be searched. A playlist on this device is listed once, as its local
 * row, not again as a server card.
 */
export function buildSearchListItems({
  presentation,
  scope,
  query,
  recentEntries,
  recentEmptyHint,
  local,
}: {
  presentation: SearchPresentation;
  scope: SearchScope;
  query: string;
  recentEntries: readonly PlaybackHistoryEntry[];
  recentEmptyHint: string;
  local: LocalSearchResults;
}): SearchListItem[] {
  if (presentation.catalog.kind === 'recent') {
    return buildRecentListItems(recentEntries, recentEmptyHint);
  }

  const links = (presentation.collections ?? []).map(
    (collection): SearchListItem => ({ type: 'collection', key: collection.id, collection })
  );
  const remote = buildRemoteListItems(presentation, scope, query);
  if (presentation.catalog.kind !== 'local') {
    // Keep the top artist ahead of a matching collection.
    const position = presentation.rows[0]?.kind === 'artist' ? 1 : 0;
    remote.splice(position, 0, ...links);
    return remote;
  }

  const localPlaylistIds = new Set(local.playlists.map((playlist) => playlist.playlistId));
  return [
    ...links,
    ...buildLocalListItems(local, { ...presentation.catalog, query }),
    ...remote.filter((item) => item.type !== 'playlist' || !localPlaylistIds.has(item.card.id)),
  ];
}

/** Render the ranked server rows in their original order. */
export function buildRemoteListItems(
  presentation: SearchPresentation,
  scope: SearchScope,
  query: string
): SearchListItem[] {
  const { catalog, playlists, rows } = presentation;
  const items: SearchListItem[] = rows.map((row) =>
    row.kind === 'playlist'
      ? { type: 'playlist', key: row.key, card: { ...row.playlist, popularity: row.popularity } }
      : { type: 'row', key: row.key, row }
  );

  // All shows a sample; each header links to a tab with more than it showed.
  for (const moreScope of presentation.moreScopes ?? []) {
    items.push({
      type: 'header',
      key: `more:${moreScope}`,
      title: `More ${moreScope}`,
      scope: moreScope,
    });
  }

  if (playlists.kind === 'unavailable') {
    items.push({
      type: 'message',
      key: 'playlists-unavailable',
      text: 'Playlists couldn’t load.',
      retry: true,
    });
  }

  // Still waiting: the first answer hasn't arrived, or a tab has more pages
  // whose rows may show even though this one showed none.
  const waiting =
    catalog.kind === 'waiting' ||
    playlists.kind === 'waiting' ||
    (scope !== 'all' && !!presentation.hasMore);
  const hasResults = rows.length > 0 || !!presentation.collections?.length;

  if (waiting && !hasResults) {
    items.push({ type: 'loading', key: 'loading' });
  } else if (!waiting && !hasResults && isAnswered(presentation)) {
    items.push({
      type: 'message',
      key: 'empty',
      text: `No results for “${query.trim()}”.`,
    });
  }

  return items;
}

/** Both halves gave a real answer, so an empty list really means no results. */
function isAnswered({ catalog, playlists }: SearchPresentation) {
  const catalogAnswered = catalog.kind === 'remote' || catalog.kind === 'none';
  const playlistsAnswered = playlists.kind === 'available' || playlists.kind === 'none';
  return catalogAnswered && playlistsAnswered;
}

/**
 * On this device, under its own header. `retryable` explains that the catalog
 * couldn't be reached while online, and offers to try again.
 */
export function buildLocalListItems(
  results: LocalSearchResults,
  { retryable, query, hideHeader }: { retryable: boolean; query: string; hideHeader?: boolean }
): SearchListItem[] {
  const items: SearchListItem[] = hideHeader
    ? []
    : [{ type: 'header', key: 'header:local', title: 'On This Device' }];

  if (retryable) {
    items.push({
      type: 'message',
      key: 'catalog-unavailable',
      text: 'Couldn’t reach the catalog. Showing what’s downloaded.',
      retry: true,
    });
  }

  for (const artist of results.artists) {
    items.push({
      type: 'local-artist',
      key: `local-artist:${artist.uuid}`,
      artist,
    });
  }
  for (const show of results.shows) {
    items.push({ type: 'local-show', key: `local-show:${show.uuid}`, show });
  }
  for (const track of results.tracks) {
    items.push({
      type: 'local-track',
      key: `local-track:${track.uuid}`,
      track,
    });
  }
  for (const playlist of results.playlists) {
    items.push({
      type: 'local-playlist',
      key: `local-playlist:${playlist.playlistId}`,
      playlist,
    });
  }

  const found =
    results.artists.length +
    results.shows.length +
    results.tracks.length +
    results.playlists.length;
  if (found === 0 && query.trim()) {
    items.push({
      type: 'message',
      key: 'local-empty',
      text: `Nothing downloaded matches “${query.trim()}”.`,
    });
  }

  return items;
}

export function buildRecentListItems(
  entries: readonly PlaybackHistoryEntry[],
  emptyHint: string
): SearchListItem[] {
  if (entries.length === 0) {
    return [{ type: 'message', key: 'recent-empty', text: emptyHint }];
  }

  return [
    { type: 'header', key: 'header:recent', title: 'Recently Played' },
    ...entries.map(
      (entry): SearchListItem => ({
        type: 'recent',
        key: `recent:${entry.show.uuid}`,
        entry,
      })
    ),
  ];
}
