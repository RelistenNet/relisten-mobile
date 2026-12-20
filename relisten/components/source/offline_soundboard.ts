import type { Source } from '@/relisten/realm/models/source';
import type { SourceRecording } from '@/relisten/realm/models/catalog';
import { recordingKind } from './recording_notes';

// A show's soundboard and the tape on this device may be different recordings.
export function hasOfflineSoundboard(
  sources: Iterable<Pick<Source, 'uuid' | 'isSoundboard' | 'upstreamIdentifier'>>,
  isOffline: (uuid: string) => boolean,
  recordingType: (uuid: string) => SourceRecording['type'] | undefined
) {
  for (const source of sources) {
    if (isOffline(source.uuid) && recordingKind(recordingType(source.uuid), source) === 'SBD')
      return true;
  }
  return false;
}
