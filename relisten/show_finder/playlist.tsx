import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useAccountScopeSource } from '@/relisten/accounts/account_context';
import { useRelistenApi } from '@/relisten/api/context';
import type { FinderQuery } from '@/relisten/api/catalog/show_finder';
import { TrackSelectionToolbar } from '@/relisten/components/header_buttons';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { PLAYLIST_LIMITS } from '@/relisten/playlists/playlist_repository';
import {
  resolvePlaylistFiles,
  TrackUnavailableError,
} from '@/relisten/playlists/playlist_search_add';
import { openPlaylistSelection } from '@/relisten/playlists/ui/playlist_selection';
import { useRealm } from '@/relisten/realm/schema';
import { trackDuration } from '@/relisten/util/duration';
import { Sheet } from './sheet';
import { reportFinder } from './events';
import type { FinderRow } from './use_results';

type Preview = NonNullable<Awaited<ReturnType<typeof resolvePlaylistFiles>>>;

export function PlaylistToolbar({
  rows,
  checked,
  query,
  cancel,
  busy,
  refresh,
}: {
  rows: FinderRow[];
  checked: Set<string>;
  query: FinderQuery;
  cancel: () => void;
  busy: boolean;
  refresh: () => void;
}) {
  const router = useRouter();
  const realm = useRealm();
  const { apiClient } = useRelistenApi();
  const scopes = useAccountScopeSource();
  const pending = useRef<AbortController | undefined>(undefined);
  const release = useRef<(() => void) | undefined>(undefined);
  const [review, setReview] = useState<Preview>();
  const [checking, setChecking] = useState(false);
  const stopChecking = useCallback(() => {
    pending.current?.abort();
    pending.current = undefined;
    setChecking(false);
    setReview(undefined);
  }, []);

  useFocusEffect(
    useCallback(() => {
      // Once handed off, the destination owns the selection until we return.
      release.current?.();
      return stopChecking;
    }, [stopChecking])
  );
  useLayoutEffect(() => {
    return () => {
      stopChecking();
      release.current?.();
    };
  }, [checked, stopChecking]);
  function open(preview: Preview) {
    const controller = pending.current;
    if (!controller || controller.signal.aborted) return;
    const scope = scopes.capture();
    release.current = openPlaylistSelection(router, {
      trackIds: preview.trackIds,
      isCurrent: () => !controller.signal.aborted && scopes.isCurrent(scope) && !realm.isClosed,
      committed: cancel,
    });
    setReview(undefined);
    pending.current = undefined;
  }
  async function add() {
    if (busy || pending.current || !checked.size) return;
    if (checked.size > PLAYLIST_LIMITS.entriesPerPlaylist) {
      Alert.alert(
        'Select fewer tracks',
        'A playlist holds up to ' +
          PLAYLIST_LIMITS.entriesPerPlaylist.toLocaleString() +
          ' entries.'
      );
      return;
    }
    const files = rows.flatMap((row) => row.files.filter((f) => checked.has(f.track.id)));
    if (files.length !== checked.size) {
      Alert.alert(
        'Results changed',
        'Please review the current matches and select your tracks again.'
      );
      cancel();
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setChecking(true);
    const scope = scopes.capture();
    const current = () => !controller.signal.aborted && scopes.isCurrent(scope) && !realm.isClosed;
    const preview = await resolvePlaylistFiles(realm, apiClient, files, current).catch(
      (error: unknown) => {
        if (!current()) return;
        reportFinder(query, 'playlist_failure');
        if (error instanceof TrackUnavailableError) {
          Alert.alert(
            'Recording changed',
            'A selected MP3 is no longer on this recording. Refresh the results to review the new matches.',
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Refresh', onPress: refresh },
            ]
          );
        } else
          Alert.alert(
            'Could not check tracks',
            'Nothing was added. Check your connection and try again.'
          );
      }
    );
    if (!current()) return;
    setChecking(false);
    if (!preview) pending.current = undefined;
    else if (preview.changes.length) setReview(preview);
    else open(preview);
  }
  return (
    <>
      <TrackSelectionToolbar
        count={checked.size}
        disabled={busy || checking}
        onCancel={cancel}
        onAdd={add}
      />
      {checking && <Text className="px-4 py-2">Checking recordings...</Text>}
      {review && (
        <Sheet
          title="Review changes"
          onClose={() => {
            pending.current = undefined;
            setReview(undefined);
          }}
          apply={() => open(review)}
        >
          <Text>
            These tracks changed on the same recording. You will add {review.trackIds.length} tracks
            after combining duplicates.
          </Text>
          {review.changes.map((track, i) => (
            <Text key={i}>
              #{track.track_position} {track.title}{' '}
              {track.duration ? trackDuration(track.duration) : ''}
            </Text>
          ))}
        </Sheet>
      )}
    </>
  );
}
