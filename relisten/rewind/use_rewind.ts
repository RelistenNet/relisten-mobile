import { useEffect, useState } from 'react';
import { useVisibleAccountUserId } from '@/relisten/accounts/visible_account';
import { useRelistenApi } from '@/relisten/api/context';
import { TrackListeningHistorySetting } from '@/relisten/realm/models/user_settings';
import { useUserSettings } from '@/relisten/realm/models/user_settings_repo';
import { useRealm } from '@/relisten/realm/schema';
import { computeRewind, type RewindStats } from '@/relisten/rewind/compute_rewind';
import { prepareRewindHistory } from '@/relisten/rewind/prepare_rewind_history';
import { buildRewindDeck, type RewindDeck } from '@/relisten/rewind/rewind_deck';
import { readRewindPlays, RewindRunDiscarded } from '@/relisten/rewind/rewind_snapshot';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import { log } from '@/relisten/util/logging';

const logger = log.extend('rewind');

export type RewindState =
  | { phase: 'preparing'; done: number; total: number }
  | { phase: 'computing' }
  | { phase: 'ready'; stats: RewindStats; deck: RewindDeck }
  | { phase: 'history_off' }
  | { phase: 'failed' };

/** One computed Rewind per owner and year, kept for the app session. */
const sessionCache = new Map<string, { stats: RewindStats; deck: RewindDeck }>();

/**
 * Runs Rewind for `year`: fills in missing catalog data (when online), reads
 * the year's plays from a snapshot, computes the stats and picks the cards.
 * December's Rewind covers the year so far and is recomputed on every open; a
 * finished year is computed once per app session.
 */
export function useRewind(year: number): RewindState {
  const realm = useRealm();
  const { apiClient } = useRelistenApi();
  const owner = useVisibleAccountUserId();
  const online = useShouldMakeNetworkRequests();
  const settings = useUserSettings();
  const historyOff =
    settings.trackListeningHistoryWithDefault() === TrackListeningHistorySetting.Never;

  const cacheKey = `${owner ?? ''}:${year}`;
  const isCurrentYear = year === new Date().getFullYear();
  const cached = isCurrentYear ? undefined : sessionCache.get(cacheKey);
  const [state, setState] = useState<RewindState>(
    cached ? { phase: 'ready', ...cached } : { phase: 'preparing', done: 0, total: 0 }
  );

  useEffect(() => {
    if (historyOff) {
      setState({ phase: 'history_off' });
      return;
    }
    if (cached) {
      return;
    }

    let cancelled = false;
    const isCancelled = () => cancelled;

    (async () => {
      try {
        await prepareRewindHistory(realm, apiClient, {
          owner,
          year,
          online,
          isCancelled,
          onProgress: (done, total) => {
            if (!cancelled) {
              setState({ phase: 'preparing', done, total });
            }
          },
        });
        if (cancelled) {
          return;
        }

        setState({ phase: 'computing' });
        const plays = await readRewindPlays(realm, {
          owner,
          year,
          cutoff: new Date(),
          isCancelled,
        });
        const stats = computeRewind(year, plays);
        const result = { stats, deck: buildRewindDeck(stats) };
        if (!isCurrentYear) {
          sessionCache.set(cacheKey, result);
        }
        if (!cancelled) {
          setState({ phase: 'ready', ...result });
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        // History cleared mid-run: show nothing rather than a partial year.
        if (!(error instanceof RewindRunDiscarded)) {
          logger.warn(`Rewind failed: ${error instanceof Error ? error.name : 'unknown_error'}`);
        }
        setState({ phase: 'failed' });
      }
    })();

    return () => {
      cancelled = true;
    };
    // A change of owner, year or connectivity starts a new run.
  }, [realm, apiClient, owner, online, year, cacheKey, cached, isCurrentYear, historyOff]);

  return state;
}
