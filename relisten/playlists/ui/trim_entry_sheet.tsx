import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useState } from 'react';
import { Alert, Platform, ScrollView, TextInput, View } from 'react-native';
import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { RelistenText } from '@/relisten/components/relisten_text';
import { useNativePlaybackProgress } from '@/relisten/player/native_playback_state_hooks';
import { useRelistenPlayerCurrentTrack } from '@/relisten/player/relisten_player_queue_hooks';
import { setEntryRange } from '@/relisten/playlists/playlist_actions';
import { showLine, trackTitle } from '@/relisten/playlists/playlist_format';
import { type PlaylistRowEntry, usePlaylistGroups } from '@/relisten/playlists/playlist_hooks';
import {
  isTrimmed,
  parseTypedTime,
  playedSeconds,
  snapRange,
} from '@/relisten/playlists/playlist_ranges';
import { toastEdit } from '@/relisten/playlists/ui/playlist_toast';
import { type RangeEnd, TrimRangeSlider } from '@/relisten/playlists/ui/trim_range_slider';
import { useRealm } from '@/relisten/realm/schema';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { trackDuration } from '@/relisten/util/duration';

/**
 * Trims a track entry to part of its file, as a sheet over the playlist. The
 * bar is the whole file; the fields under it take a typed time. While the
 * track plays, Set to Now puts an end at the playhead. Nothing is saved until
 * Save, which is one edit and one undo step.
 */
export default function TrimEntrySheet() {
  const { playlistId, entryId } = useLocalSearchParams<{ playlistId: string; entryId: string }>();
  const groups = usePlaylistGroups(playlistId ?? '');
  const row = groups
    .flatMap((group) => group.entries)
    .find((candidate) => candidate.entry.entryId === entryId);
  const durationSeconds = row?.sourceTrack?.duration;

  if (!row || row.status !== 'playable' || !durationSeconds) {
    return (
      <View className="flex-1 items-center bg-relisten-blue-900 px-8 pt-16">
        <RelistenText className="text-center text-gray-400">
          {row ? 'This track’s details haven’t loaded yet.' : 'This track was removed.'}
        </RelistenText>
      </View>
    );
  }
  return (
    <TrimEditor
      playlistId={playlistId!}
      row={row}
      durationMs={Math.round(durationSeconds * 1000)}
    />
  );
}

function TrimEditor({
  playlistId,
  row,
  durationMs,
}: {
  playlistId: string;
  row: PlaylistRowEntry;
  durationMs: number;
}) {
  const realm = useRealm();
  const router = useRouter();
  // An iOS form sheet lays its content out under the native header.
  const sheetHeaderHeight = useHeaderHeight();
  const topInset = Platform.OS === 'ios' ? sheetHeaderHeight : 0;
  const entryId = row.entry.entryId;
  // The range as it would be stored: null ends are the file's own.
  const [draft, setDraft] = useState<{ startMs: number | null; endMs: number | null }>({
    startMs: row.entry.startMs ?? null,
    endMs: row.entry.endMs ?? null,
  });
  const startMs = draft.startMs ?? 0;
  const endMs = Math.min(draft.endMs ?? durationMs, durationMs);

  const current = useRelistenPlayerCurrentTrack();
  const progress = useNativePlaybackProgress();
  // "In any form": as this entry, another entry of the track, or the whole show.
  const playing = current?.sourceTrack.uuid === row.sourceTrack!.uuid;
  const playheadMs =
    playing && progress?.elapsed !== undefined
      ? Math.min(durationMs, Math.round(progress.elapsed * 1000))
      : undefined;

  const setEnd = (end: RangeEnd, ms: number) =>
    setDraft(
      end === 'start'
        ? snapRange(ms, endMs, durationMs, 'start')
        : snapRange(startMs, ms, durationMs, 'end')
    );

  const save = () => {
    let changed: boolean;
    try {
      changed = setEntryRange(realm, playlistId, entryId, draft);
    } catch (error) {
      // An alert, since the sheet covers the toast. The trim stays open.
      Alert.alert(error instanceof Error ? error.message : 'Couldn’t save that.');
      return;
    }
    router.back();
    toastEdit(
      realm,
      playlistId,
      changed,
      isTrimmed(draft) ? `Trimmed ${trackTitle(row)}` : `Cleared trim on ${trackTitle(row)}`
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Trim' }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Cancel"
          icon={nativeMenuIcons.close}
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          accessibilityLabel="Save"
          icon={nativeMenuIcons.done}
          variant="done"
          onPress={save}
        />
      </Stack.Toolbar>

      {/* The scroll view is the sheet's root, as in the add-to-playlist sheet; nested in a
          View, iOS showed it for a moment on opening and then a blank sheet. */}
      <ScrollView
        style={{ flex: 1, backgroundColor: RelistenBlue[900] }}
        contentContainerStyle={{
          paddingHorizontal: 16,
          paddingTop: topInset + 16,
          paddingBottom: 32,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <RelistenText className="text-lg font-bold" numberOfLines={2}>
          {trackTitle(row)}
        </RelistenText>
        <RelistenText className="text-sm text-gray-400" numberOfLines={1}>
          {showLine(row)}
        </RelistenText>

        <RelistenText className="mt-6 text-center text-base">
          {isTrimmed(draft)
            ? `Plays ${trackDuration(startMs / 1000)} – ${trackDuration(endMs / 1000)} (${trackDuration(playedSeconds(draft, durationMs / 1000))})`
            : `Plays the whole track (${trackDuration(durationMs / 1000)})`}
        </RelistenText>

        <View className="mt-3">
          <TrimRangeSlider
            durationMs={durationMs}
            startMs={startMs}
            endMs={endMs}
            playheadMs={playheadMs}
            onMove={setEnd}
          />
          <View className="flex-row justify-between px-1">
            <RelistenText className="text-xs text-gray-400">0:00</RelistenText>
            <RelistenText className="text-xs text-gray-400">
              {trackDuration(durationMs / 1000)}
            </RelistenText>
          </View>
        </View>

        <EndRow
          label="Start"
          ms={startMs}
          playheadMs={playheadMs}
          onSet={(ms) => setEnd('start', ms)}
        />
        <EndRow label="End" ms={endMs} playheadMs={playheadMs} onSet={(ms) => setEnd('end', ms)} />

        {isTrimmed(draft) && (
          <RelistenButton
            className="mt-6"
            intent="outline"
            onPress={() => setDraft({ startMs: null, endMs: null })}
          >
            Clear Trim
          </RelistenButton>
        )}
        <RelistenText className="mt-4 text-sm text-gray-400">
          Times are in the track’s own time, like setlists and timestamps. A trim is at least 5
          seconds long.
        </RelistenText>
      </ScrollView>
    </>
  );
}

/** One end of the range: a field for a typed time, and Set to Now while the track plays. */
function EndRow({
  label,
  ms,
  playheadMs,
  onSet,
}: {
  label: string;
  ms: number;
  playheadMs: number | undefined;
  onSet: (ms: number) => void;
}) {
  // Null while not being typed in, so the field follows the bar.
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => {
    const seconds = typed === null ? null : parseTypedTime(typed);
    if (seconds !== null) {
      onSet(seconds * 1000);
    }
    setTyped(null);
  };

  return (
    <View className="mt-4 flex-row items-center">
      <RelistenText className="w-14 text-base">{label}</RelistenText>
      <TextInput
        accessibilityLabel={`${label} time`}
        className="h-10 flex-1 rounded-md bg-relisten-blue-800 px-3 text-base text-white"
        value={typed ?? trackDuration(ms / 1000)}
        onFocus={() => setTyped(trackDuration(ms / 1000))}
        onChangeText={setTyped}
        onSubmitEditing={commit}
        onEndEditing={commit}
        keyboardType="numbers-and-punctuation"
        returnKeyType="done"
        selectTextOnFocus
        cursorColor={RelistenBlue[400]}
        selectionColor={RelistenBlue[600]}
      />
      {playheadMs !== undefined && (
        <RelistenButton className="ml-2" size="sm" onPress={() => onSet(playheadMs)}>
          Set to Now
        </RelistenButton>
      )}
    </View>
  );
}
