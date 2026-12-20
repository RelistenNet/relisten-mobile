import { expect, it } from 'vitest';
import { hasOfflineSoundboard } from './offline_soundboard';

it('requires offline audio on the soundboard itself, even when a matrix carries the old SBD flag', () => {
  const sources = [
    { uuid: 'aud', isSoundboard: false, upstreamIdentifier: 'aud' },
    { uuid: 'matrix', isSoundboard: true, upstreamIdentifier: 'matrix' },
    { uuid: 'board', isSoundboard: true, upstreamIdentifier: 'sbd' },
  ];
  const offline = new Set(['aud', 'matrix']);
  const matches = () =>
    hasOfflineSoundboard(
      sources,
      (id) => offline.has(id),
      (id) => (id === 'matrix' ? 'Matrix' : undefined)
    );
  expect(matches()).toBe(false);
  offline.add('board');
  expect(matches()).toBe(true);
});
