import { Ionicons } from '@expo/vector-icons';
import { useTrimPreview } from './use_trim_preview';
import { MIN_RANGE_MS } from '../playlist_operations';
import { PlaybackSource } from '@/relisten/player/shared_state';
import {
  usePlaybackSource,
  useNativePlaybackProgress,
} from '@/relisten/player/native_playback_state_hooks';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useState } from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  TextInput,
  Text,
  StyleSheet,
  View,
  Pressable,
  Keyboard,
  ActivityIndicator,
} from 'react-native';
import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import { RelistenText } from '@/relisten/components/relisten_text';
import { useRelistenPlayerCurrentTrack } from '@/relisten/player/relisten_player_queue_hooks';
import { setEntryRange } from '@/relisten/playlists/playlist_actions';
import { showLine, trackTitle } from '@/relisten/playlists/playlist_format';
import { type PlaylistRowEntry, usePlaylistGroups } from '@/relisten/playlists/playlist_hooks';
import {
  isTrimmed,
  parseTypedTime,
  PREVIEW_MS,
  REPLAY_MS,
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
  const { playlistId, entryId } = useLocalSearchParams<{
    playlistId: string;
    entryId: string;
  }>();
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
  const [draft, setDraft] = useState<{
    startMs: number | null;
    endMs: number | null;
  }>({
    startMs: row.entry.startMs ?? null,
    endMs: row.entry.endMs ?? null,
  });
  const startMs = draft.startMs ?? 0;
  const endMs = Math.min(draft.endMs ?? durationMs, durationMs);

  const current = useRelistenPlayerCurrentTrack();
  const progress = useNativePlaybackProgress();
  // "In any form": as this entry, another entry of the track, or the whole show.
  const source = usePlaybackSource();
  const matchesQueue = current?.sourceTrack.uuid === row.sourceTrack!.uuid;
  const queuePosition =
    matchesQueue && progress?.elapsed !== undefined
      ? Math.min(
          durationMs,
          Math.round(
            (progress.elapsed + (source === PlaybackSource.Sonos ? 0 : current.clipStartSeconds)) *
              1000
          )
        )
      : undefined;

  const { playingSide, playheadMs, loading, playing, toggle, seek, listen, stop, replayEnd } =
    useTrimPreview(row.sourceTrack!, source, queuePosition);
  const [scrubbing, setScrubbing] = useState<number>();
  // The navigation bar can save while a field still has focus. Always derive
  // the preview and the saved value from the same input.
  const [input, setInput] = useState<{ end: RangeEnd; text: string } | null>(null);
  const adjusted = (end: RangeEnd, ms: number) =>
    end === 'start'
      ? snapRange(ms, endMs, durationMs, 'start')
      : snapRange(startMs, ms, durationMs, 'end');
  const seconds = input ? parseTypedTime(input.text) : null;
  const preview = input && seconds != null ? adjusted(input.end, seconds * 1000) : draft;
  const start = preview.startMs ?? 0;
  const finish = Math.min(preview.endMs ?? durationMs, durationMs);
  const cursor = scrubbing ?? playheadMs ?? (toggle ? start : undefined);
  const setEnd = (side: RangeEnd, ms: number, nudge = false) => {
    const next = snapRange(
      side === 'start' ? ms : start,
      side === 'end' ? ms : finish,
      durationMs,
      side
    );
    setInput(null);
    setDraft(next);
    if (nudge && side === 'end' && replayEnd) {
      replayEnd(next.startMs ?? 0, next.endMs ?? durationMs);
    } else {
      stop();
    }
  };
  const shortClip = finish - start <= PREVIEW_MS;
  const invalid =
    input &&
    (seconds == null ||
      !Number.isFinite(seconds) ||
      Math.abs(seconds * 1000 - (input.end === 'start' ? start : finish)) > 1);
  const commit = (side: RangeEnd) => {
    if (input?.end !== side || invalid) return;
    setDraft(preview);
    setInput(null);
  };

  const save = () => {
    if (invalid) {
      Alert.alert(
        'Check the trim times',
        'Use m:ss or seconds and leave at least 5 seconds inside the track.'
      );
      return;
    }
    let changed: boolean;
    try {
      changed = setEntryRange(realm, playlistId, entryId, preview);
    } catch (error) {
      // An alert, since the sheet covers the toast. The trim stays open.
      Alert.alert(error instanceof Error ? error.message : 'Couldn’t save that.');
      return;
    }
    stop();
    router.back();
    toastEdit(
      realm,
      playlistId,
      changed,
      isTrimmed(preview) ? `Trimmed ${trackTitle(row)}` : `Cleared trim on ${trackTitle(row)}`
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Trim' }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Cancel"
          icon={nativeMenuIcons.close}
          onPress={() => {
            stop();
            router.back();
          }}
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
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
      >
        <RelistenText className="text-lg font-bold" numberOfLines={2}>
          {trackTitle(row)}
        </RelistenText>
        <RelistenText className="text-sm text-gray-400" numberOfLines={1}>
          {showLine(row)}
        </RelistenText>

        <View className="mt-3 flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            {toggle && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={loading ? 'Cancel playback' : playing ? 'Pause' : 'Play'}
                disabled={!!invalid && !playing}
                onPress={() => toggle(start, finish)}
                className="h-11 w-11 items-center justify-center active:opacity-60 disabled:opacity-40"
              >
                {loading ? (
                  <ActivityIndicator color="white" />
                ) : (
                  <Ionicons
                    name={playing ? 'pause-circle' : 'play-circle'}
                    size={42}
                    color="white"
                  />
                )}
              </Pressable>
            )}
            {cursor != null && (
              <RelistenText className="text-lg font-semibold tabular-nums">
                {trackDuration(cursor / 1000)}
              </RelistenText>
            )}
          </View>
          <RelistenText className="text-sm text-gray-400 tabular-nums">
            {isTrimmed(preview) ? 'Clip' : 'Track'} length {trackDuration((finish - start) / 1000)}
          </RelistenText>
        </View>
        {/* Keep both handles clear of Android's edge swipe for Back. */}
        <View className="android:mx-5">
          <TrimRangeSlider
            durationMs={durationMs}
            startMs={start}
            endMs={finish}
            playheadMs={cursor}
            onScrub={setScrubbing}
            onSeek={seek && !invalid ? (ms) => seek(ms, finish) : undefined}
            onMove={setEnd}
          />
          <View className="flex-row justify-between px-1">
            <RelistenText className="text-xs text-gray-400">0:00</RelistenText>
            <RelistenText className="text-xs text-gray-400">
              {trackDuration(durationMs / 1000)}
            </RelistenText>
          </View>
        </View>

        {(['start', 'end'] as const).map((side) => {
          const time = side === 'start' ? start : finish;
          const active = playingSide === side;
          const earlier = side === 'start' ? 0 : start + MIN_RANGE_MS;
          const later = side === 'start' ? finish - MIN_RANGE_MS : durationMs;
          return (
            <EndRow
              key={side}
              side={side}
              time={time}
              bounds={[earlier, later]}
              text={input?.end === side ? input.text : undefined}
              onChange={(text) => {
                stop();
                setInput({ end: side, text });
              }}
              onCommit={() => commit(side)}
              playheadMs={playheadMs}
              onSet={(ms, nudge) => setEnd(side, ms, nudge)}
              preview={
                listen && {
                  play: () => listen(side, start, finish),
                  label: shortClip ? 'Play clip' : side === 'start' ? 'First 10s' : 'Last 10s',
                  active,
                  loading: active && loading,
                  disabled: !!invalid,
                }
              }
            />
          );
        })}
        {invalid && (
          <RelistenText className="mt-3 text-amber-300">
            Use m:ss or seconds. Leave at least 5 seconds inside the track.
          </RelistenText>
        )}

        {listen && !invalid && (
          <RelistenText className="mt-4 text-center text-sm text-gray-400">
            {replayEnd
              ? `Tap −1s or +1s to replay the last ${REPLAY_MS / 1000} seconds.`
              : shortClip
                ? 'The preview plays your entire clip.'
                : `The end preview stops at ${trackDuration(finish / 1000)}.`}
          </RelistenText>
        )}
        {isTrimmed(preview) && (
          <Pressable
            className="mt-3 h-11 flex-row items-center justify-center gap-2 active:opacity-60"
            accessibilityRole="button"
            onPress={() => {
              stop();
              setInput(null);
              setDraft({ startMs: null, endMs: null });
            }}
          >
            <Ionicons name="refresh-outline" size={17} color="#b6c5c9" />
            <Text style={[styles.action, { color: '#b6c5c9' }]}>Clear Trim</Text>
          </Pressable>
        )}
      </ScrollView>
    </>
  );
}

function EndRow({
  side,
  time,
  bounds: [min, max],
  text,
  onChange,
  onCommit,
  playheadMs,
  onSet,
  preview,
}: {
  side: RangeEnd;
  time: number;
  bounds: [number, number];
  text?: string;
  onChange: (text: string) => void;
  onCommit: () => void;
  playheadMs?: number;
  onSet: (ms: number, nudge?: boolean) => void;
  preview?: {
    play: () => void;
    label: string;
    active: boolean;
    loading: boolean;
    disabled: boolean;
  };
}) {
  const label = side === 'start' ? 'Start' : 'End';
  const canUseNow = playheadMs != null && playheadMs >= min && playheadMs <= max;
  return (
    <View style={[styles.section, side === 'end' && styles.divider]}>
      <View style={styles.row}>
        <RelistenText className="w-12 font-semibold">{label}</RelistenText>
        <TextInput
          accessibilityLabel={`${label} time`}
          accessibilityHint="Enter minutes and seconds."
          className="min-w-0 flex-1 rounded-lg bg-relisten-blue-800 px-3 py-3 text-xl font-bold text-white tabular-nums"
          value={text ?? trackDuration(time / 1000)}
          onChangeText={onChange}
          onEndEditing={onCommit}
          keyboardType="numbers-and-punctuation"
          returnKeyType="done"
          selectTextOnFocus
          cursorColor={RelistenBlue[400]}
          selectionColor={RelistenBlue[600]}
        />
        {preview && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              preview.active ? 'Stop preview' : `Preview ${side}, ${preview.label}`
            }
            disabled={preview.disabled}
            onPress={preview.play}
            style={({ pressed }) => [
              styles.play,
              preview.active && styles.playing,
              (pressed || preview.disabled) && styles.dim,
            ]}
          >
            {preview.loading ? (
              <ActivityIndicator size="small" color="white" />
            ) : (
              <Ionicons name={preview.active ? 'stop' : 'play'} color="white" size={16} />
            )}
            <Text style={styles.action}>{preview.active ? 'Stop' : preview.label}</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.row}>
        <View style={styles.steps}>
          {[-10, -1, 1, 10].map((delta, index) => {
            const disabled = delta < 0 ? time <= min : time >= max;
            const deltaLabel = `${delta > 0 ? '+' : '−'}${Math.abs(delta)}s`;
            return (
              <Pressable
                key={delta}
                accessibilityRole="button"
                accessibilityLabel={`Move ${side} ${Math.abs(delta)} ${Math.abs(delta) === 1 ? 'second' : 'seconds'} ${delta < 0 ? 'earlier' : 'later'}`}
                disabled={disabled}
                onPress={() => {
                  Keyboard.dismiss();
                  onSet(time + delta * 1000, true);
                }}
                style={({ pressed }) => [styles.step, pressed && styles.pressed]}
              >
                {index > 0 && <View style={styles.separator} />}
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[styles.action, disabled && styles.dim]}
                >
                  {deltaLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {(preview || playheadMs != null) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Set ${side} to now`}
            disabled={!canUseNow}
            onPress={() => canUseNow && onSet(playheadMs)}
            style={({ pressed }) => [styles.now, (!canUseNow || pressed) && styles.dim]}
          >
            <Text style={[styles.action, styles.nowLabel]}>Set to Now</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 12, paddingTop: 16 },
  divider: { marginTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#365058' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  action: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  play: {
    width: '34%',
    minWidth: 100,
    maxWidth: 120,
    minHeight: 44,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: RelistenBlue[700],
  },
  playing: { backgroundColor: RelistenBlue[600] },
  dim: { opacity: 0.42 },
  steps: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#10353e',
    borderRadius: 12,
    overflow: 'hidden',
  },
  step: { minHeight: 44, flex: 1, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: RelistenBlue[700] },
  separator: {
    position: 'absolute',
    left: 0,
    height: 20,
    width: StyleSheet.hairlineWidth,
    backgroundColor: '#52727a',
  },
  now: {
    minHeight: 44,
    width: '34%',
    minWidth: 100,
    maxWidth: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nowLabel: { color: RelistenBlue[200] },
});
