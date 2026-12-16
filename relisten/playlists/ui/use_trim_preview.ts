import { useEffect, useState } from 'react';
import { Alert, AppState, Keyboard, Platform } from 'react-native';
import { nativePlayer, RelistenPlaybackState } from '@/modules/relisten-audio-player';
import { PlayerQueueTrack } from '@/relisten/player/relisten_player_queue';
import { useRelistenPlayer } from '@/relisten/player/relisten_player_hooks';
import { type PlaybackSource, isRemoteSource } from '@/relisten/player/shared_state';
import type { SourceTrack } from '@/relisten/realm/models/source_track';
import { previewWindow } from '../playlist_ranges';
import type { RangeEnd } from './trim_range_slider';

type Preview = { side: RangeEnd; start: number; end: number; replay: boolean };

/** Leave the playhead where the listener stopped so Set to Now works after playback. */
export function useTrimPreview(track: SourceTrack, source: PlaybackSource | undefined) {
  const player = useRelistenPlayer();
  const enabled = Platform.OS === 'ios' && !isRemoteSource(source);
  const [active, setActive] = useState<Preview>();
  const [position, setPosition] = useState<number>();
  const [atCut, setAtCut] = useState(false);

  const stop = () => {
    setActive(undefined);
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
    setAtCut(false);
    if (active?.side === side) {
      setActive(undefined);
      return;
    }
    setPosition(undefined);
    setActive({ side, ...previewWindow(side, start, end), replay: false });
  };

  const replayEnd = (start: number, end: number) => {
    setPosition(undefined);
    setAtCut(false);
    setActive({ side: 'end', ...previewWindow('replay', start, end), replay: true });
  };

  return {
    playingSide: active?.side,
    position,
    stop,
    listen: enabled ? listen : undefined,
    replayEnd: enabled && (active?.side === 'end' || atCut) ? replayEnd : undefined,
  };
}
