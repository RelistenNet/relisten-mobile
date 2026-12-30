import { describe, expect, it, vi } from 'vitest';
import { nowPlayingMomentUrl } from './now_playing_moment_url';

vi.mock('expo-crypto', () => ({}));

const trackUrl =
  'https://relisten.net/phish/1997/11/22/tweezer?source=0hn2d0n6bfed8jcymzpp3j5x2x&tid=ab12cd';
const recordingUrl = 'https://relisten.net/phish/1997/11/22?source=0hn2d0n6bfed8jcymzpp3j5x2x';
const playlist = {
  publicCode: '0123456789abcdef0123456789abcdef',
  name: 'Fall ’97 Jams',
  ownerUsername: 'someone',
};
const entryId = 'playlist_entry_0123456789abcdefghjkmnpqrs';

describe('now playing moment links', () => {
  it('opens a track at the moment', () => {
    expect(
      nowPlayingMomentUrl({ track: { url: trackUrl, exact: true }, fileSeconds: 754.6 })
    ).toEqual({ url: `${trackUrl}&t=12m34s`, exact: true });
  });

  it('opens a public playlist at the entry and its file time', () => {
    expect(
      nowPlayingMomentUrl({
        track: { url: trackUrl, exact: true },
        playlist,
        entryId,
        fileSeconds: 3723,
      })
    ).toEqual({
      url: `https://relisten.net/playlists/${playlist.publicCode}?entry=0123456789abcdefghjkmnpqrs&t=1h2m3s`,
      exact: true,
    });
  });

  it('opens the track from the start at 0:00', () => {
    expect(nowPlayingMomentUrl({ track: { url: trackUrl, exact: true }, fileSeconds: 0 })).toEqual({
      url: trackUrl,
      exact: true,
    });
  });

  it('gives no time to a link to a whole recording', () => {
    expect(
      nowPlayingMomentUrl({ track: { url: recordingUrl, exact: false }, fileSeconds: 754 })
    ).toEqual({ url: recordingUrl, exact: false });
  });

  it('opens the track when the playlist entry is unknown', () => {
    expect(
      nowPlayingMomentUrl({ track: { url: trackUrl, exact: true }, playlist, fileSeconds: 60 })
    ).toEqual({ url: `${trackUrl}&t=1m`, exact: true });
  });
});
