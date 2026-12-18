import { describe, expect, it } from 'vitest';
import { recordingDescription, recordingExcerpt, recordingProvider } from './recording_notes';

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
      recordingExcerpt({ description: 'Source: show notes' }, provider.isArchive)
    ).toBeUndefined();
  });

  it('keeps the rig, position and credit together, without including the setlist in the excerpt', () => {
    const rig =
      'Source: Schoeps mk41v > MixPre6\nLocation: OTS, DFC\nRecorded and Transferred by phishrabbi';
    const taperNotes = 'Phish\nMadison Square Garden\n\n' + rig + '\nSet One:\nFree';
    const recording = { taperNotes, description: '<p>Show notes</p>' };
    expect(recordingExcerpt(recording, false)).toBe(rig);
    expect(recordingDescription(recording)).toBe(recording.description);
  });

  it('finds a recording after an HTML setlist in a cached Archive description', () => {
    const provider = recordingProvider(
      [{ for_source: true, label: 'View on archive.org', url: 'https://archive.org/details/tape' }],
      'tape'
    );
    expect(provider).toMatchObject({ label: 'tape', url: 'https://archive.org/details/tape' });
    const description =
      '<p>Set 1: Tweezer &gt; Reba &gt; Ghost</p><b>source:</b>&nbsp;AKG460b&gt;D8 ots by JK<br />transfer: DAT &gt; FLAC';
    expect(recordingExcerpt({ description }, provider.isArchive)).toBe(
      'source: AKG460b>D8 ots by JK\ntransfer: DAT > FLAC'
    );
    expect(recordingDescription({ description })).toBe(description);
  });

  it('omits the excerpt for a setlist-only Archive description', () => {
    expect(
      recordingExcerpt({ description: 'Set 1: Scarlet > Fire\n2001 > Ghost' }, true)
    ).toBeUndefined();
  });

  it('shows an unlabeled signal chain but does not duplicate existing recording details', () => {
    const description = 'Phish\nSchoeps MK41>Nbox>Sony PCMD50 (24/48 wav) OTS/LOC';
    expect(recordingExcerpt({ description }, true)).toBe(description.split('\n')[1]);
    expect(recordingExcerpt({ description, lineage: 'Master > DAT' }, true)).toBeUndefined();
  });

  it('keeps a short excerpt when the structured source refers to the notes', () => {
    const taperNotes = 'Betty Board with AUD splices\n\nBoard transfer details';
    expect(recordingExcerpt({ source: 'Matrix (see notes)', taperNotes }, true)).toBe(
      'Betty Board with AUD splices'
    );
  });

  it('omits duplicate notes but keeps a description with additional credits', () => {
    const taperNotes = 'Source: MK41 > DAT\nTransferred by Alex';
    const description = '<p>Source: MK41 &gt; DAT<br />Transferred by Alex</p>';
    expect(recordingDescription({ taperNotes, description })).toBeUndefined();
    const linked = description.replace('Alex', '<a href="https://example.org/alex">Alex</a>');
    expect(recordingDescription({ taperNotes, description: linked })).toBe(linked);
    const extended = description + '<p>Patched by Sam</p>';
    expect(recordingDescription({ taperNotes, description: extended })).toBe(extended);
  });
});
