import type { SourceRecording } from './catalog';
import type { Source } from './source';

export type RecordingKind = 'MATRIX' | 'SBD' | 'AUD' | 'FM';

export function recordingKind(
  type: SourceRecording['type'] | undefined,
  source: Partial<Pick<Source, 'isSoundboard' | 'upstreamIdentifier'>>
): RecordingKind | undefined {
  switch (type) {
    case 'Matrix':
      return 'MATRIX';
    case 'SBD':
    case 'AUD':
    case 'FM':
      return type;
    case undefined:
      // Old offline rows predate recording_type. A matrix may also be flagged soundboard.
      if (/[.-](?:mtx|matrix)[.-]/i.test(source.upstreamIdentifier ?? '')) return 'MATRIX';
      if (source.isSoundboard) return 'SBD';
  }
}
