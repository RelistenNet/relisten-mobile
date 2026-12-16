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
import type { RangeEnd } from './trim_range_slider';

type Preview = { side: RangeEnd | 'clip'; start: number; end: number; replay: boolean };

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
  const [active, setActive] = useState<Preview>();
  const [paused, setPaused] = useState(false);
  const [position, setPosition] = useState<number>();
  const [atCut, setAtCut] = useState(false);

  const stop = (cursor?: number) => {
    setActive(undefined);
    setPosition(cursor);
    setAtCut(false);
  };

  const begin = (next: Preview) => {
    setActive(next);
    setPaused(false);
    setPosition(undefined);
    setAtCut(false);
  };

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
        if (!cancelled && ms != null) setPosition(Math.round(ms));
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
      setAtCut(finished && active.side === 'end');
      setPosition(finished ? active.end : undefined);
      setActive(undefined);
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

  const playing = active ? !paused : queuePlaying;
  const loading = !!active && position == null;
  const playheadMs = active
    ? (position ?? active.start)
    : queuePlaying
      ? queuePosition
      : (position ?? queuePosition);

  const toggle = (start: number, end: number) => {
    Keyboard.dismiss();
    if (active) {
      if (loading) {
        stop(active.start);
        return;
      }
      void nativePlayer.setClipPreviewPaused(!paused);
      setPaused(!paused);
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
    replayEnd: enabled && (active?.side === 'end' || atCut) ? replayEnd : undefined,
  };
}
