import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, Platform } from 'react-native';
import { nativePlayer, RelistenPlaybackState } from '@/modules/relisten-audio-player';
import { PlayerQueueTrack } from '@/relisten/player/relisten_player_queue';
import { useRelistenPlayer } from '@/relisten/player/relisten_player_hooks';
import { type PlaybackSource, isRemoteSource } from '@/relisten/player/shared_state';
import type { SourceTrack } from '@/relisten/realm/models/source_track';
import { previewWindow } from '../playlist_ranges';
import type { RangeEnd } from './trim_range_slider';

/** The preview has its own clock. Leave the playhead where the listener
 * stopped it, so Set to Now works without racing moving audio. */
export function useTrimPreview(track: SourceTrack, source: PlaybackSource | undefined) {
  const player = useRelistenPlayer();
  const enabled = Platform.OS === 'ios' && !isRemoteSource(source);
  const [playingSide, setPlayingSide] = useState<RangeEnd>();
  const [position, setPosition] = useState<number>();
  const request = useRef(0);

  const stop = useCallback((keepPosition = false) => {
    request.current++;
    setPlayingSide(undefined);
    if (!keepPosition) setPosition(undefined);
    if (Platform.OS === 'ios') void nativePlayer.stopClipPreview();
  }, []);

  useEffect(() => {
    if (!enabled) {
      setPlayingSide(undefined);
      setPosition(undefined);
      return;
    }
    return () => {
      request.current++;
      void nativePlayer.stopClipPreview();
    };
  }, [enabled]);

  useEffect(() => {
    if (!playingSide || !enabled) return;
    const id = request.current;
    const timer = setInterval(async () => {
      const ms = await nativePlayer.clipPreviewPosition();
      if (id === request.current && ms != null) setPosition(Math.round(ms));
    }, 125);
    return () => clearInterval(timer);
  }, [playingSide, enabled]);

  const listen = async (side: RangeEnd, start: number, end: number) => {
    Keyboard.dismiss();
    if (playingSide === side) {
      stop(true);
      return;
    }
    const id = ++request.current;
    const window = previewWindow(side, start, end);
    setPosition(undefined);
    setPlayingSide(side);
    if (
      player.state === RelistenPlaybackState.Playing ||
      player.state === RelistenPlaybackState.Stalled
    ) {
      player.pause();
    }
    let finished = false;
    try {
      const { url } = PlayerQueueTrack.fromSourceTrack(track).toStreamable(false);
      finished = await nativePlayer.previewClip(url, window.start, window.end);
    } catch {
      if (request.current === id) {
        Alert.alert(
          'Couldn’t play preview',
          'Check your connection or download this track and try again.'
        );
      }
    }
    if (request.current === id) {
      request.current++;
      setPosition(finished ? window.end : undefined);
      setPlayingSide(undefined);
    }
  };

  return { playingSide, position, stop, listen: enabled ? listen : undefined };
}
