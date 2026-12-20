import type { LibraryIndex } from '../library_index';
import type { SourceRecording } from './catalog';
import { recordingKind } from './recording_kind';
import type { Source } from './source';

export type OfflinePreference = 'any' | 'sbd';
type Tape = Pick<Source, 'uuid' | 'isSoundboard' | 'upstreamIdentifier'>;
type RecordingType = (uuid: string) => SourceRecording['type'] | undefined;

export function offlineSoundboard<T extends Tape>(
  sources: Iterable<T>,
  isOffline: (uuid: string) => boolean,
  recordingType: RecordingType
) {
  for (const source of sources) {
    if (isOffline(source.uuid) && recordingKind(recordingType(source.uuid), source) === 'SBD')
      return source;
  }
}

export function initialSource<T extends Tape>(
  sources: readonly T[],
  library: Pick<LibraryIndex, 'sourceHasOfflineTracks' | 'isFavorite'>,
  preferOffline: OfflinePreference | undefined,
  recordingType: RecordingType
) {
  const isOffline = (uuid: string) => library.sourceHasOfflineTracks(uuid);
  if (preferOffline === 'sbd') {
    const board = offlineSoundboard(sources, isOffline, recordingType);
    if (board) return board;
  }
  const candidates = preferOffline ? sources.filter((s) => isOffline(s.uuid)) : sources;
  return (
    candidates.find((s) => library.isFavorite('source', s.uuid)) ?? candidates[0] ?? sources[0]
  );
}
