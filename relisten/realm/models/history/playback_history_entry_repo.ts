import { useQuery, useRealm } from '@/relisten/realm/schema';
import { PlaybackHistoryEntry } from '@/relisten/realm/models/history/playback_history_entry';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useVisibleAccountUserId } from '@/relisten/accounts/visible_account';
import { filterVisibleHistory, visibleHistory } from '@/relisten/history/visible_history';

export function useTotalListeningTime(): number {
  const owner = useVisibleAccountUserId();
  const allEntries = useQuery(
    {
      type: PlaybackHistoryEntry,
      query: (query) => filterVisibleHistory(query, owner),
    },
    [owner]
  );

  const totalSeconds = useMemo(() => {
    let total = 0;
    for (const entry of allEntries) {
      total += entry.sourceTrack.duration ?? 0;
    }
    return total;
  }, [allEntries]);

  return totalSeconds;
}

export interface ArtistYearListeningTime {
  year: number;
  totalSeconds: number;
}

export interface ArtistListeningTime {
  uuid: string;
  artistName: string;
  totalSeconds: number;
  years: ArtistYearListeningTime[];
}

export function useListeningTimeByArtist(): ArtistListeningTime[] {
  const owner = useVisibleAccountUserId();
  const allEntries = useQuery(
    {
      type: PlaybackHistoryEntry,
      query: (query) => filterVisibleHistory(query, owner),
    },
    [owner]
  );

  return useMemo(() => {
    const artist: Record<
      string,
      {
        uuid: string;
        artistName: string;
        totalSeconds: number;
        years: Record<number, number>;
      }
    > = {};

    for (const entry of allEntries) {
      const uuid = entry.artist.uuid;
      if (!artist[uuid]) {
        artist[uuid] = {
          uuid: uuid,
          artistName: entry.artist.name,
          totalSeconds: 0,
          years: {},
        };
      }
      const duration = entry.sourceTrack.duration ?? 0;
      artist[uuid].totalSeconds += duration;
      const year = entry.playbackStartedAt.getFullYear();
      artist[uuid].years[year] = (artist[uuid].years[year] ?? 0) + duration;
    }

    return Object.values(artist)
      .sort((a, b) => b.totalSeconds - a.totalSeconds)
      .map(({ years, ...rest }) => ({
        ...rest,
        years: Object.entries(years)
          .map(([year, totalSeconds]) => ({ year: Number(year), totalSeconds }))
          .sort((a, b) => b.year - a.year),
      }));
  }, [allEntries]);
}

export function useHistoryRecentlyPlayedShows(
  limit: number = 6
): ReadonlyArray<PlaybackHistoryEntry> {
  const owner = useVisibleAccountUserId();
  const recentlyPlayed = useQuery(
    {
      type: PlaybackHistoryEntry,
      query: (query) =>
        filterVisibleHistory(query, owner).sorted('playbackStartedAt', /* reverse= */ true),
    },
    [owner]
  );

  const recentlyPlayedShows = useMemo(() => {
    const recentlyPlayedShowUuids: string[] = [];
    const entryByShowUuid: { [uuid: string]: PlaybackHistoryEntry } = {};

    for (const entry of recentlyPlayed) {
      if (recentlyPlayedShowUuids.indexOf(entry.show.uuid) === -1) {
        recentlyPlayedShowUuids.push(entry.show.uuid);
        entryByShowUuid[entry.show.uuid] = entry;
      }

      if (recentlyPlayedShowUuids.length >= limit) {
        break;
      }
    }

    return recentlyPlayedShowUuids.map((uuid) => entryByShowUuid[uuid]);
  }, [limit, recentlyPlayed]);

  return recentlyPlayedShows;
}

const EARLY_EXIT_TRACK_COUNT = 100;
const EARLY_EXIT_UNIQUE_ARTISTS = 3;
const EARLY_EXIT_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const SCAN_CHUNK_SIZE = 200;

// Computed once per app run for each visible owner: an account switch shows that account's artists.
let cachedTopPlayed: { owner: string | null; uuids: ReadonlyArray<string> } | null = null;

function cachedTopPlayedFor(owner: string | null) {
  return cachedTopPlayed?.owner === owner ? cachedTopPlayed.uuids : null;
}

function rankTopPlayedArtistUuids(
  counts: Map<string, number>,
  sortNames: Map<string, string>,
  limit: number
): ReadonlyArray<string> {
  if (counts.size === 0) {
    return [];
  }

  return [...counts.entries()]
    .sort((a, b) => {
      const countDiff = b[1] - a[1];
      if (countDiff !== 0) {
        return countDiff;
      }
      return (sortNames.get(a[0]) ?? '').localeCompare(sortNames.get(b[0]) ?? '');
    })
    .slice(0, limit)
    .map(([uuid]) => uuid);
}

export function useTopPlayedArtistUuidsOnce(
  limit: number = 6,
  enabled: boolean = true
): ReadonlyArray<string> {
  const realm = useRealm();
  const owner = useVisibleAccountUserId();
  const [topPlayed, setTopPlayed] = useState<ReadonlyArray<string>>(
    cachedTopPlayedFor(owner) ?? []
  );
  const scheduledRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const cached = cachedTopPlayedFor(owner);
    if (cached !== null) {
      setTopPlayed(cached);
      return;
    }

    if (scheduledRef.current === owner) {
      return;
    }

    scheduledRef.current = owner;
    let cancelled = false;

    const task = requestIdleCallback(() => {
      if (cancelled) {
        return;
      }

      const cachedNow = cachedTopPlayedFor(owner);
      if (cachedNow !== null) {
        setTopPlayed(cachedNow);
        return;
      }

      const entries = visibleHistory(realm, owner)
        .sorted('playbackStartedAt', /* reverse= */ true)
        .snapshot();
      const cutoffTime = Date.now() - EARLY_EXIT_DAYS_MS;
      const counts = new Map<string, number>();
      const sortNames = new Map<string, string>();
      let index = 0;
      let uniqueArtists = 0;
      const total = entries.length;

      const finish = () => {
        const computed = rankTopPlayedArtistUuids(counts, sortNames, limit);
        cachedTopPlayed = { owner, uuids: computed };
        if (!cancelled) {
          setTopPlayed(computed);
        }
      };

      const scanChunk = () => {
        if (cancelled) {
          return;
        }

        const end = Math.min(index + SCAN_CHUNK_SIZE, total);
        let shouldStop = false;

        while (index < end) {
          // Snapshot membership is stable, but clearing history turns deleted slots into null.
          const entry = entries[index] as PlaybackHistoryEntry | null;
          if (!entry) {
            index += 1;
            continue;
          }
          const artist = entry.artist;
          const uuid = artist?.uuid;

          if (uuid) {
            const prev = counts.get(uuid) ?? 0;
            counts.set(uuid, prev + 1);
            if (prev === 0) {
              uniqueArtists += 1;
              if (!sortNames.has(uuid)) {
                sortNames.set(uuid, artist.sortName);
              }
            }
          }

          const processed = index + 1;
          if (uniqueArtists >= EARLY_EXIT_UNIQUE_ARTISTS) {
            if (processed >= EARLY_EXIT_TRACK_COUNT) {
              shouldStop = true;
              index += 1;
              break;
            }

            if (entry.playbackStartedAt.getTime() < cutoffTime) {
              shouldStop = true;
              index += 1;
              break;
            }
          }

          index += 1;
        }

        if (shouldStop || index >= total) {
          finish();
          return;
        }

        setTimeout(scanChunk, 0);
      };

      scanChunk();
    });

    return () => {
      cancelled = true;
      cancelIdleCallback(task);
      // A cancelled scan didn't finish, so the next run for this owner has to start one.
      if (cachedTopPlayedFor(owner) === null) {
        scheduledRef.current = undefined;
      }
    };
  }, [enabled, limit, owner, realm]);

  return topPlayed;
}
