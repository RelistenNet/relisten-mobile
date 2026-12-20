import { expect, it } from 'vitest';
import { initialSource, offlineSoundboard } from './source_selection';

const audience = { uuid: 'aud', isSoundboard: false, upstreamIdentifier: 'aud' };
const board = { uuid: 'board', isSoundboard: true, upstreamIdentifier: 'sbd' };
const matrix = { uuid: 'matrix', isSoundboard: true, upstreamIdentifier: 'matrix' };
const recordingType = (uuid: string) => (uuid === 'matrix' ? ('Matrix' as const) : undefined);

it('opens the offline audience tape even when an online soundboard is the favorite', () => {
  const sources = [board, audience];
  const library = {
    sourceHasOfflineTracks: (id?: string | null) => id === audience.uuid,
    isFavorite: (_: string, id?: string | null) => id === board.uuid,
  };
  expect(initialSource(sources, library, undefined, recordingType)).toBe(board);
  expect(initialSource(sources, library, 'any', recordingType)).toBe(audience);
});

it('requires an offline soundboard for SBD and opens it ahead of an offline favorite or matrix', () => {
  const sources = [audience, matrix, board];
  const offline = new Set(['aud', 'matrix']);
  const library = {
    sourceHasOfflineTracks: (id?: string | null) => !!id && offline.has(id),
    isFavorite: (_: string, id?: string | null) => id === audience.uuid,
  };
  expect(offlineSoundboard(sources, library.sourceHasOfflineTracks, recordingType)).toBeUndefined();
  offline.add(board.uuid);
  expect(initialSource(sources, library, 'sbd', recordingType)).toBe(board);
});
