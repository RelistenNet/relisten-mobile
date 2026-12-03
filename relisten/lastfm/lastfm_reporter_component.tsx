import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useRealm } from '@/relisten/realm/schema';
import { useRelistenPlayerCurrentTrack } from '@/relisten/player/relisten_player_queue_hooks';
import {
  useRelistenPlayer,
  useRelistenPlayerPlaybackState,
} from '@/relisten/player/relisten_player_hooks';
import { RelistenPlaybackState } from '@/modules/relisten-audio-player';
import { LastFmService } from '@/relisten/lastfm/lastfm_service';
import { useLastFmSettings } from '@/relisten/realm/models/lastfm_settings_repo';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';

function useLastFmService() {
  const realm = useRealm();
  const serviceRef = useRef<LastFmService | null>(null);

  useEffect(() => {
    if (!realm || serviceRef.current) {
      return;
    }

    serviceRef.current = new LastFmService(realm);
  }, [realm]);

  return serviceRef;
}

function useLastFmConnectivity(serviceRef: React.MutableRefObject<LastFmService | null>) {
  const shouldMakeNetworkRequests = useShouldMakeNetworkRequests();
  const settings = useLastFmSettings();
  const settingsRef = useRef(settings);

  useEffect(() => {
    if (!settings) {
      return;
    }

    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    if (!serviceRef.current) {
      return;
    }

    serviceRef.current.setConnectivity(shouldMakeNetworkRequests);

    if (shouldMakeNetworkRequests && settingsRef.current) {
      serviceRef.current.flushQueue(settingsRef.current);
    }
  }, [shouldMakeNetworkRequests, serviceRef]);

  useEffect(() => {
    if (!serviceRef.current || !shouldMakeNetworkRequests || !settings) {
      return;
    }

    serviceRef.current.flushQueue(settings);
  }, [serviceRef, settings, shouldMakeNetworkRequests]);

  useEffect(() => {
    if (!serviceRef.current) {
      return;
    }

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && settingsRef.current) {
        serviceRef.current?.flushQueue(settingsRef.current);
      }
    });

    return () => {
      subscription.remove();
    };
  }, [serviceRef]);

  return settings;
}

export function LastFmReporterComponent() {
  const currentTrack = useRelistenPlayerCurrentTrack();
  const player = useRelistenPlayer();
  const playbackState = useRelistenPlayerPlaybackState();
  const serviceRef = useLastFmService();
  const settings = useLastFmConnectivity(serviceRef);
  const lastNowPlayingIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (
      !serviceRef.current ||
      !settings ||
      !currentTrack ||
      playbackState !== RelistenPlaybackState.Playing
    ) {
      return;
    }

    if (lastNowPlayingIdRef.current === currentTrack.identifier) {
      return;
    }

    lastNowPlayingIdRef.current = currentTrack.identifier;
    serviceRef.current.handleTrackStart(currentTrack, settings);
  }, [currentTrack, playbackState, settings]);

  // The listener reads the latest settings without resubscribing on every render.
  const latestSettings = useRef(settings);
  useEffect(() => {
    latestSettings.current = settings;
  }, [settings]);

  // Listens to the player directly rather than through React state, so two
  // plays reported in one render (a short track, then the next) both scrobble.
  useEffect(() => {
    const teardown = player.onShouldReportTrack.addListener((event) => {
      if (serviceRef.current && latestSettings.current) {
        serviceRef.current.handleScrobbleEvent(event, latestSettings.current);
      }
    });
    return () => {
      teardown();
    };
  }, [player, serviceRef]);

  return <></>;
}
