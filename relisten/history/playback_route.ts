import type { AudioOutputRoute } from '@/modules/relisten-audio-player';

/**
 * Where a play was heard when it qualified. It's the route at that moment: a
 * play handed from CarPlay to the phone mid-track isn't split, so it's good for
 * "most plays in the car," not for time by route. Sonos plays come from the
 * account, which records them from Sonos's own reports.
 */
export type PlaybackRoute =
  | 'phone'
  | 'airplay'
  | 'bluetooth'
  | 'carplay'
  | 'wired'
  | 'chromecast'
  | 'sonos'
  | 'other';

/** The route for a play on this device. `route` is the native output, absent on web. */
export function playbackRouteOf(isCasting: boolean, route: AudioOutputRoute | null): PlaybackRoute {
  if (isCasting) {
    return 'chromecast';
  }
  if (!route?.isExternal) {
    return 'phone';
  }
  switch (route.kind) {
    case 'airplay':
    case 'bluetooth':
    case 'wired':
      return route.kind;
    case 'car':
      return 'carplay';
    default:
      // Binaries built before the native side reported a kind.
      return 'other';
  }
}

/** The account's app type 3 is Sonos; other app types played on a device whose route the account doesn't know. */
export function accountPlayRoute(appType: number): PlaybackRoute | undefined {
  return appType === 3 ? 'sonos' : undefined;
}
