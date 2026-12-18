import { describe, expect, it } from 'vitest';
import { recordingNotes, recordingProvider } from './recording_notes';

describe('recording notes', () => {
  it('uses the recording link and keeps show commentary out of the preview', () => {
    const provider = recordingProvider(
      [
        {
          for_source: false,
          provider: 'phish.net',
          label: 'View on phish.net',
          url: 'https://phish.net/setlists/',
        },
        {
          for_source: true,
          provider: 'phish.in',
          label: 'View on phish.in',
          url: 'https://phish.in/2025-12-31',
        },
      ],
      '12345'
    );
    expect(provider.identifier).toBeUndefined();
    expect(provider).toMatchObject({
      label: 'View on phish.in',
      url: 'https://phish.in/2025-12-31',
    });
    expect(
      recordingNotes({ description: 'Source: show notes' }, provider.isArchive)
    ).toBeUndefined();
  });

  it('keeps the rig, position and credit together, without including the setlist in the excerpt', () => {
    const rig =
      'Source: Schoeps mk41v > MixPre6\nLocation: OTS, DFC\nRecorded and Transferred by phishrabbi';
    const taperNotes = 'Phish\nMadison Square Garden\n\n' + rig + '\nSet One:\nFree';
    expect(recordingNotes({ taperNotes, description: 'Show notes' }, false)).toEqual({
      label: 'Taper notes',
      preview: rig,
      text: taperNotes,
    });
  });

  it('finds a recording after an HTML setlist in a cached Archive description', () => {
    const provider = recordingProvider(
      [{ for_source: true, label: 'View on archive.org', url: 'https://archive.org/details/tape' }],
      'tape'
    );
    expect(provider).toMatchObject({ label: 'tape', url: 'https://archive.org/details/tape' });
    const description =
      '<p>Set 1: Tweezer &gt; Reba &gt; Ghost</p><b>source:</b>&nbsp;AKG460b&gt;D8 ots by JK<br />transfer: DAT &gt; FLAC';
    expect(recordingNotes({ description }, provider.isArchive)).toEqual({
      label: 'Archive description',
      preview: 'source: AKG460b>D8 ots by JK\ntransfer: DAT > FLAC',
      text: 'Set 1: Tweezer > Reba > Ghost\nsource: AKG460b>D8 ots by JK\ntransfer: DAT > FLAC',
    });
  });

  it('omits the excerpt for a setlist-only Archive description', () => {
    expect(
      recordingNotes({ description: 'Set 1: Scarlet > Fire\n2001 > Ghost' }, true)?.preview
    ).toBeUndefined();
  });

  it('shows an unlabeled signal chain but does not duplicate existing recording details', () => {
    const description = 'Phish\nSchoeps MK41>Nbox>Sony PCMD50 (24/48 wav) OTS/LOC';
    expect(recordingNotes({ description }, true)?.preview).toBe(description.split('\n')[1]);
    expect(recordingNotes({ description, lineage: 'Master > DAT' }, true)?.preview).toBeUndefined();
  });

  it('shows the note referenced by a structured source without losing the full text', () => {
    const taperNotes = 'Betty Board with AUD splices\n\nBoard transfer details';
    expect(recordingNotes({ source: 'Matrix (see notes)', taperNotes }, true)).toMatchObject({
      text: taperNotes,
      preview: 'Betty Board with AUD splices',
    });
  });
});
