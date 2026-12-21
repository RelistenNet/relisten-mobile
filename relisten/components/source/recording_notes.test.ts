import { describe, expect, it } from 'vitest';
import { recordingDescription, recordingPreview, recordingProvider } from './recording_notes';

describe('recording notes', () => {
  const recordingExcerpt = (source: Parameters<typeof recordingPreview>[0], isArchive: boolean) =>
    recordingPreview(source, isArchive).excerpt;

  it('uses only the published mix even when the notes include percentages', () => {
    const source = { taper: 'Dan Haugh', description: 'SBD + AUD Matrix Mix (60%-SBD/40%-AUD)' };
    const recording = { type: 'Matrix' } as const;
    expect(recordingPreview(source, true, { ...recording, mix: 'AUD Matrix' }).fields).toEqual([
      ['Taper', 'Dan Haugh'],
      ['Mix', 'AUD Matrix'],
    ]);
    expect(recordingPreview(source, true, recording).fields).toEqual([['Taper', 'Dan Haugh']]);
  });

  it.each([
    ['AUD', 'AUD'],
    ['FM', 'FM'],
    ['unknown', undefined],
  ] as const)('trusts the published type %s over the board flag and notes', (type, kind) => {
    expect(
      recordingPreview({ isSoundboard: true, taperNotes: 'Matrix patch' }, true, { type }).kind
    ).toBe(kind);
  });

  it('keeps a matrix distinct from a soundboard in the offline cache before refresh', () => {
    expect(
      recordingPreview({ upstreamIdentifier: 'phish.mtx.flac16', isSoundboard: true }, true).kind
    ).toBe('MATRIX');
  });

  it('shows distinct microphone placement and mix without repeating the source chain', () => {
    expect(
      recordingPreview({ source: 'SBD + AKG > Sony D8' }, true, {
        type: 'Matrix',
        equipment: 'AKG > Sony D8',
        micPosition: '8 ft stand',
        mix: 'Stereo matrix',
      }).fields
    ).toEqual([
      ['Source', 'SBD + AKG > Sony D8'],
      ['Position', '8 ft stand'],
      ['Mix', 'Stereo matrix'],
    ]);
  });

  it('shows each issue once and keeps the rest of the taper notes', () => {
    const preview = recordingPreview(
      { lineage: 'DAT > FLAC', taperNotes: 'DAT > FLAC\n-- Piano distortion\n-- Thanks to Rob' },
      true,
      { issues: ['-- Piano distortion', 'Piano distortion'] }
    );
    expect(preview.fields).toEqual([
      ['Lineage', 'DAT > FLAC'],
      ['Issues', 'Piano distortion'],
    ]);
    expect(preview.notes).toBe('Thanks to Rob');
  });

  it('reserves excerpts for tapes without structured information', () => {
    const notes = { taperNotes: 'Source: Schoeps > DAT' };
    expect(recordingExcerpt({ ...notes, taper: 'Alex' }, true)).toBeUndefined();
    expect(
      recordingExcerpt({ ...notes, source: 'See notes', lineage: 'DAT' }, true)
    ).toBeUndefined();
    expect(recordingPreview(notes, true, { equipment: 'Schoeps' }).excerpt).toBeUndefined();
  });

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
    const taperNotes =
      'Phish\nMadison Square Garden\n\n' + rig + '\nSet One (91:17):\n01. Crowd/Intro';
    const recording = { taperNotes, description: '<p>Show notes</p>' };
    expect(recordingExcerpt(recording, false)).toBe(rig);
    expect(recordingDescription(recording)).toBe(recording.description);
  });

  it('finds a recording after an HTML setlist in a cached Archive.org description', () => {
    const provider = recordingProvider(
      [{ for_source: true, label: 'View on archive.org', url: 'https://archive.org/details/tape' }],
      'tape'
    );
    expect(provider).toMatchObject({
      name: 'Archive.org',
      label: 'tape',
      url: 'https://archive.org/details/tape',
    });
    const description =
      '<p>Set 1: Tweezer &gt; Reba &gt; Ghost</p><b>source:</b>&nbsp;AKG460b&gt;D8 ots by JK<br />transfer: DAT &gt; FLAC';
    expect(recordingExcerpt({ description }, provider.isArchive)).toBe(
      'source: AKG460b>D8 ots by JK\ntransfer: DAT > FLAC'
    );
    expect(recordingDescription({ description })).toBe(description);
  });

  it('omits the excerpt for a setlist-only Archive.org description', () => {
    expect(
      recordingExcerpt({ description: 'Set 1: Scarlet > Fire\n2001 > Ghost' }, true)
    ).toBeUndefined();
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
