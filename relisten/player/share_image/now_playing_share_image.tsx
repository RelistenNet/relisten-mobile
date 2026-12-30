import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRelistenApi } from '@/relisten/api/context';
import { showToast } from '@/relisten/components/toast';
import { useRelistenPlayer } from '@/relisten/player/relisten_player_hooks';
import { useRealm } from '@/relisten/realm/schema';
import { shareCard } from '@/relisten/rewind/share/share_card';
import { playerDisplayDate } from '@/relisten/player/ui/player_display_helpers';
import { trackDuration } from '@/relisten/util/duration';
import { log } from '@/relisten/util/logging';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import { type NowPlayingMoment, nowPlayingMoment } from './now_playing_moment';
import { NowPlayingShareCard, SHARE_IMAGE_FRAME } from './now_playing_share_card';

const logger = log.extend('share-image');
/** The most a share waits for the card to draw before capturing it anyway. */
const DRAW_TIMEOUT_MS = 1_000;

let request: ((options: { timestamp: boolean }) => void) | undefined;

/**
 * Shares the playing track as an image. With `timestamp`, it shows where
 * playback is and its code opens the track there; without, the code opens
 * the track from its start. The image is drawn by `NowPlayingShareImageHost`,
 * so this works from the player or from a sheet over it.
 */
export function shareNowPlayingImage({ timestamp }: { timestamp: boolean }) {
  request?.({ timestamp });
}

/**
 * Draws the image for `shareNowPlayingImage` and shares it. Mount once,
 * before the app's screens, which cover the frame while it is captured.
 */
export function NowPlayingShareImageHost() {
  const realm = useRealm();
  const player = useRelistenPlayer();
  const { apiClient } = useRelistenApi();
  const online = useShouldMakeNetworkRequests();
  const [moment, setMoment] = useState<NowPlayingMoment | null>(null);
  const frame = useRef<ComponentRef<typeof View>>(null);
  // Called as the frame lays out and as the logo loads; the card is drawn after both.
  const drew = useRef<(() => void) | null>(null);
  const busy = useRef(false);
  const latest = useRef({ realm, player, api: online ? apiClient : null });
  useEffect(() => {
    latest.current = { realm, player, api: online ? apiClient : null };
  }, [realm, player, apiClient, online]);

  useEffect(() => {
    const share = async (timestamp: boolean) => {
      const { realm, player, api } = latest.current;
      const current = player.queue.currentTrack;
      if (!current) return;
      // The moment the listener asked to share, before any wait for a link.
      const elapsed = timestamp ? Math.floor(player.progress?.elapsed ?? 0) : null;
      const next = await nowPlayingMoment(realm, api, current, elapsed).catch((error) => {
        logger.warn('Could not make a share link', error);
        return undefined;
      });
      if (!next) {
        showToast('Couldn’t share what’s playing. Try again.');
        return;
      }
      const drawn = new Promise<void>((resolve) => {
        let waiting = 2;
        const timeout = setTimeout(resolve, DRAW_TIMEOUT_MS);
        drew.current = () => {
          waiting -= 1;
          if (waiting === 0) {
            clearTimeout(timeout);
            resolve();
          }
        };
      });
      setMoment(next);
      await drawn;
      drew.current = null;
      // Layout is done; let the frame paint before it is captured.
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await shareCard(
        frame,
        {
          // Without characters a file name can't hold, such as a segue's ">".
          fileName: `Relisten - ${next.title}`.replace(/[/\\:*?"<>|]/g, '').trim(),
          message: shareMessage(next),
        },
        SHARE_IMAGE_FRAME
      );
    };

    request = ({ timestamp }) => {
      if (busy.current) return;
      busy.current = true;
      void share(timestamp).finally(() => {
        busy.current = false;
        setMoment(null);
      });
    };
    return () => {
      request = undefined;
    };
  }, []);

  if (!moment) {
    return null;
  }
  return (
    <View
      ref={frame}
      collapsable={false}
      pointerEvents="none"
      style={styles.frame}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={() => drew.current?.()}
    >
      <NowPlayingShareCard moment={moment} onLogoLoad={() => drew.current?.()} />
    </View>
  );
}

function shareMessage(moment: NowPlayingMoment) {
  const what = `${moment.title} by ${moment.artistName} (${playerDisplayDate(moment.displayDate)})`;
  const where = moment.playlist ? ` from the playlist “${moment.playlist.name}”` : '';
  const when = moment.exact && moment.elapsed ? ` at ${trackDuration(moment.elapsed)}` : '';
  return `Listening to ${what}${where}${when} on @relistenapp: ${moment.url}`;
}

const styles = StyleSheet.create({
  frame: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: SHARE_IMAGE_FRAME.width,
    height: SHARE_IMAGE_FRAME.height,
  },
});
