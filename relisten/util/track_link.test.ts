import { expect, it, vi } from 'vitest';
import {
  resolveTrackLink,
  playbackOptions,
  exactTrackPath,
  formatTimeParam,
  parseTimeParam,
} from './track_link';
import { parseUuidTypedId } from './typed_uuid_id';

vi.mock('expo-crypto', () => ({}));

const source = '0hn2d0n6bfed8jcymzpp3j5x2x';
const uuid = parseUuidTypedId('source_' + source, 'source')!;
const first = {
  uuid: 'one',
  slug: '01-tweezermp3',
  upstreamSlug: '01-tweezermp3',
  normalizedSlug: 'tweezer',
  shortId: '000001',
};
const second = {
  uuid: 'two',
  slug: 'tweezer',
  upstreamSlug: 'tweezer',
  normalizedSlug: 'tweezer-2',
  shortId: '000002',
};
const tapes = [{ uuid, allSourceTracks: () => [first, second] }];

it('searches whole columns in different orders on plain and source links', () => {
  expect(resolveTrackLink(tapes, { trackSlug: 'tweezer' }).trackUuid).toBe('one');
  for (const id of [uuid, source, 'source_' + source]) {
    expect(resolveTrackLink(tapes, { trackSlug: 'tweezer', source: id }).trackUuid).toBe('two');
  }
  expect(resolveTrackLink(tapes, { trackSlug: 'tweezer~000001', source }).trackUuid).toBe('one');
  expect(resolveTrackLink(tapes, { trackSlug: 'tweezer-2' }).trackUuid).toBe('two');
  const reversed = [{ uuid, allSourceTracks: () => [second, first] }];
  expect(resolveTrackLink(reversed, { trackSlug: 'tweezer' }).trackUuid).toBe('one');
});

it('checks all spellings on each tape before moving to the next', () => {
  const other = {
    uuid: 'other',
    allSourceTracks: () => [{ ...second, uuid: 'three', slug: 'else', normalizedSlug: 'else' }],
  };
  expect(resolveTrackLink([other, ...tapes], { trackSlug: 'tweezer' }).trackUuid).toBe('three');
  expect(resolveTrackLink([...tapes, other], { trackSlug: 'else' }).trackUuid).toBe('three');
  expect(resolveTrackLink([...tapes, other], { tid: '000001', source: 'other' })).toMatchObject({
    sourceUuid: 'other',
    needsRefresh: true,
  });
  expect(
    resolveTrackLink([...tapes, other], { trackSlug: 'else', source }).trackUuid
  ).toBeUndefined();
});

it.each([
  { tid: '' },
  { tid: '00000i' },
  { tid: '000003' },
  { trackSlug: 'tweezer~' },
  { trackSlug: 'tweezer~000001', tid: '000002' },
  { trackSlug: 'tweezer~000001~000002' },
  { source: 'not-a-source' },
  { source: '', tid: '000001' },
])('never falls back to text or another recording for %o', (params) => {
  expect(resolveTrackLink(tapes, { trackSlug: 'tweezer', ...params }).trackUuid).toBeUndefined();
});

it('only passes a supported timestamp with an autoplay target', () => {
  expect(playbackOptions(undefined, true, '90')).toEqual({});
  expect(playbackOptions('one', false, '90')).toEqual({
    focusTrackUuid: 'one',
  });
  expect(playbackOptions('one', true, '1h2m3s')).toEqual({
    playTrackUuid: 'one',
    startSeconds: 3723,
  });
  expect(playbackOptions('one', true, '90.5')).toMatchObject({
    startSeconds: 90.5,
  });
  expect(playbackOptions('one', true, '90abc')).toEqual({
    playTrackUuid: 'one',
  });
});

it('shares the legacy tape and slug with a leading-zero track ID', () => {
  expect(exactTrackPath(second, source)).toBe(`tweezer?source=${source}&tid=000002`);
  expect(exactTrackPath({ ...second, shortId: '12hyj' }, source)).toBeUndefined();
});

it('writes link times that read back to the same second', () => {
  expect(formatTimeParam(0)).toBeUndefined();
  expect(formatTimeParam(0.9)).toBeUndefined();
  expect(formatTimeParam(Number.NaN)).toBeUndefined();
  expect(formatTimeParam(45.7)).toBe('45s');
  expect(formatTimeParam(754)).toBe('12m34s');
  expect(formatTimeParam(3600)).toBe('1h');
  expect(formatTimeParam(3723)).toBe('1h2m3s');
  for (const seconds of [1, 59, 60, 61, 3599, 3601, 7322]) {
    expect(parseTimeParam(formatTimeParam(seconds))).toBe(seconds);
  }
});
