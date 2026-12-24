import { useEffect, useState } from 'react';
import { Alert, AppState, Keyboard, Platform } from 'react-native';
import { nativePlayer, RelistenPlaybackState } from '@/modules/relisten-audio-player';
import { PlayerQueueTrack } from '@/relisten/player/relisten_player_queue';
import {
  useRelistenPlayer,
  useRelistenPlayerPlaybackState,
} from '@/relisten/player/relisten_player_hooks';
import { type PlaybackSource, isRemoteSource } from '@/relisten/player/shared_state';
import type { SourceTrack } from '@/relisten/realm/models/source_track';
import { clipPlaybackWindow, previewWindow } from '../playlist_ranges';
import type { RangeEnd } from '@/relisten/components/range_slider';

type Preview = {
  side: RangeEnd | 'clip';
  start: number;
  end: number;
  replay: boolean;
};

type PreviewState =
  | { kind: 'idle'; position?: number }
  | { kind: 'loading'; window: Preview }
  | { kind: 'playing' | 'paused'; window: Preview; position: number }
  | { kind: 'atCut'; position: number };

/** Leave the playhead where the listener stopped so Set to Now works after playback. */
export function useTrimPreview(
  track: SourceTrack,
  source: PlaybackSource | undefined,
  queuePosition?: number
) {
  const player = useRelistenPlayer();
  const enabled = (Platform.OS === 'ios' || Platform.OS === 'android') && !isRemoteSource(source);
  const state = useRelistenPlayerPlaybackState();
  const queuePlaying =
    queuePosition != null &&
    (state === RelistenPlaybackState.Playing || state === RelistenPlaybackState.Stalled);
  const [preview, setPreview] = useState<PreviewState>({ kind: 'idle' });
  // Keep the window identity stable across polling and pause/resume.
  const active = 'window' in preview ? preview.window : undefined;
  const position = 'position' in preview ? preview.position : undefined;
  const stop = (cursor?: number) => setPreview({ kind: 'idle', position: cursor });
  const begin = (window: Preview) => setPreview({ kind: 'loading', window });

  useEffect(() => {
    if (!enabled) {
      stop();
      return;
    }
    if (!active) return;

    // Each window owns its timer and its native playback. Even a second tap
    // on the same end replaces both, including outstanding position reads.
    let cancelled = false;
    let polling: ReturnType<typeof setInterval> | undefined;
    const play = async () => {
      if (AppState.currentState !== 'active') {
        stop();
        return;
      }
      if (
        player.state === RelistenPlaybackState.Playing ||
        player.state === RelistenPlaybackState.Stalled
      ) {
        player.pause();
      }
      polling = setInterval(async () => {
        const ms = await nativePlayer.clipPreviewPosition();
        if (cancelled || ms == null) return;
        setPreview((current) => {
          if (!('window' in current) || current.window !== active) return current;
          return {
            kind: current.kind === 'paused' ? 'paused' : 'playing',
            window: active,
            position: Math.round(ms),
          };
        });
      }, 125);
      let finished = false;
      try {
        const { url } = PlayerQueueTrack.fromSourceTrack(track).toStreamable(false);
        finished = await nativePlayer.previewClip(url, active.start, active.end);
      } catch {
        if (!cancelled) {
          Alert.alert(
            'Couldn’t play preview',
            'Check your connection or download this track and try again.'
          );
        }
      }
      if (cancelled) return;
      cancelled = true;
      if (finished && active.side === 'end') setPreview({ kind: 'atCut', position: active.end });
      else stop(finished ? active.end : undefined);
    };

    // Let a burst of nudges settle before opening another stream.
    const timer = setTimeout(() => void play(), active.replay ? 220 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearInterval(polling);
      void nativePlayer.stopClipPreview();
    };
  }, [active, enabled, player, track]);

  const listen = (side: RangeEnd, start: number, end: number) => {
    Keyboard.dismiss();
    if (active?.side === side) {
      stop(position);
      return;
    }
    begin({ side, ...previewWindow(side, start, end), replay: false });
  };

  const replayEnd = (start: number, end: number) => {
    begin({ side: 'end', ...previewWindow('replay', start, end), replay: true });
  };

  const playing = active ? preview.kind !== 'paused' : queuePlaying;
  const loading = preview.kind === 'loading';
  const playheadMs = active
    ? (position ?? active.start)
    : queuePlaying
      ? queuePosition
      : (position ?? queuePosition);

  const toggle = (start: number, end: number) => {
    Keyboard.dismiss();
    if (preview.kind === 'loading') {
      stop(preview.window.start);
    } else if (preview.kind === 'playing' || preview.kind === 'paused') {
      const pause = preview.kind === 'playing';
      void nativePlayer.setClipPreviewPaused(pause);
      setPreview({ ...preview, kind: pause ? 'paused' : 'playing' });
    } else if (queuePlaying) {
      player.pause();
    } else {
      begin({ side: 'clip', ...clipPlaybackWindow(start, end, playheadMs), replay: false });
    }
  };

  const seek = (ms: number, end: number) => {
    Keyboard.dismiss();
    if (playing && ms < end) {
      begin({ side: 'clip', start: ms, end, replay: false });
    } else {
      if (queuePlaying) player.pause();
      stop(ms);
    }
  };

  return {
    playingSide: active?.side,
    playheadMs,
    loading,
    playing,
    // Only keep a local cursor. A live queue keeps reporting its own time.
    stop: () => stop(queuePlaying ? undefined : position),
    toggle: enabled ? toggle : undefined,
    seek: enabled ? seek : undefined,
    listen: enabled ? listen : undefined,
    replayEnd:
      enabled && (active?.side === 'end' || preview.kind === 'atCut') ? replayEnd : undefined,
  };
}
