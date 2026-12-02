import { describe, expect, it } from 'vitest';
import { accountPlayRoute, playbackRouteOf } from '@/relisten/history/playback_route';

describe('playback route', () => {
  it('names where a play on this device was heard', () => {
    expect(playbackRouteOf(true, { name: 'Phone', isExternal: false, kind: 'builtIn' })).toBe(
      'chromecast'
    );
    expect(playbackRouteOf(false, { name: 'Speaker', isExternal: false, kind: 'builtIn' })).toBe(
      'phone'
    );
    expect(playbackRouteOf(false, null)).toBe('phone');
    expect(playbackRouteOf(false, { name: 'Car', isExternal: true, kind: 'car' })).toBe('carplay');
    expect(playbackRouteOf(false, { name: 'AirPods', isExternal: true, kind: 'bluetooth' })).toBe(
      'bluetooth'
    );
    expect(playbackRouteOf(false, { name: 'Old binary', isExternal: true })).toBe('other');
  });

  it('marks only Sonos among plays from the account', () => {
    expect(accountPlayRoute(3)).toBe('sonos');
    expect(accountPlayRoute(1)).toBeUndefined();
  });
});
