import { describe, expect, it } from 'vitest';
import { recordingDescription, recordingPreview, recordingProvider } from './recording_notes';

describe('recording notes', () => {
  const recordingExcerpt = (source: Parameters<typeof recordingPreview>[0], isArchive: boolean) =>
    recordingPreview(source, isArchive).excerpt;

  it.each([
    ['60%-SBD/40%-AUD', '60% SBD / 40% AUD'],
    ['60%-AUD/40%-SBD', '40% SBD / 60% AUD'],
  ])('keeps both Rochester inputs across a setlist and identifies %s', (ratio, mix) => {
    const heading = 'SBD + AUD Matrix Mix (' + ratio + ')';
    const inputs =
      'SBD: DSBD > Sony MD > CD >\nPeak > AIFF > FLAC\nTaper: Dan Haugh\nAUD: FOB > Schoeps Mk4 > TCD-D8\nLocation: 25th row left';
    const blocks = [heading, inputs];
    if (ratio.startsWith('60%-AUD')) blocks.reverse();
    const description =
      blocks.join('<br>Set 1<br>01 [09:36] Punch You in the Eye<br>---------<br>') +
      '<br>------<br>Tech Notes<br>FLAC files decoded';
    expect(recordingPreview({ description }, true)).toMatchObject({
      kind: 'MATRIX',
      mix,
      excerpt: inputs.replace('>\n', '> '),
    });
  });

  it('keeps the audience tape distinct from a mix or a soundboard patch', () => {
    const description =
      'Taper: Dan Haugh\nAUD: FOB > Schoeps Mk4 > TCD-D8\nLocation: 25th row left\nSBD patch from a matrix';
    expect(recordingPreview({ description }, true)).toMatchObject({
      kind: 'AUD',
      excerpt: description,
    });
    expect(
      recordingPreview({ source: 'SBD > DAT', taperNotes: 'AUD splice from a matrix' }, true).kind
    ).toBe('SBD');
    expect(recordingPreview({ description: 'Set 1: Reba > Ghost' }, true).kind).toBeUndefined();
  });

  it('keeps the matrix ratio in the notes alongside a structured source', () => {
    const source = 'Matrix 3 Source Mix - SBD1 > DAT';
    const taperNotes = 'SBD + AUD Matrix 3 Source Mix(48%-SBD/52%-AUD)';
    expect(recordingPreview({ source, taperNotes, isSoundboard: true }, true)).toMatchObject({
      kind: 'MATRIX',
      mix: '48% SBD / 52% AUD',
      excerpt: undefined,
    });
  });

  it.each([
    ['2 Source Matrix by Dusborne; Audience 1; Audience 2', 'MATRIX'],
    ['Nakamichi CM304 > Sony D5M *OTS at SBD', 'AUD'],
    ['5.1 Surround Sound - SBD + AUD (FOB)', undefined],
    ['Audience (matrix??)', undefined],
    ['', 'SBD'],
  ])('checks the source alongside the soundboard flag for "%s"', (source, expected) => {
    expect(recordingPreview({ source, isSoundboard: true }, true).kind).toBe(expected);
  });

  it('keeps the mic position with the correct input and ignores references to other mixes', () => {
    const description = [
      'SBD + AUD Matrix Mix (40%-SBD/60%-AUD)',
      'SBD: DSBD > DAT',
      'Set 1',
      '01. Intro',
      '02. Reba',
      'Taper: Dan Haugh',
      'AUD: FOB > Schoeps Mk4',
      'Location: 25th row',
    ].join('\n');
    expect(recordingPreview({ description }, true).excerpt).toBe(
      'SBD: DSBD > DAT\nTaper: Dan Haugh\nAUD: FOB > Schoeps Mk4\nLocation: 25th row'
    );
    expect(
      recordingPreview(
        { source: 'Audience recording', taperNotes: 'Matrix patch for the encore' },
        true
      ).kind
    ).toBe('AUD');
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

  it('shows an unlabeled signal chain but does not duplicate existing recording details', () => {
    const description = 'Phish\nSchoeps MK41>Nbox>Sony PCMD50 (24/48 wav) OTS/LOC';
    expect(recordingExcerpt({ description }, true)).toBe(description.split('\n')[1]);
    expect(recordingExcerpt({ description, lineage: 'Master > DAT' }, true)).toBeUndefined();
  });

  it('keeps a short excerpt when the structured source refers to the notes', () => {
    const taperNotes = 'Tech Notes\n\nBetty Board with\nAUD splices\n\nBoard transfer details';
    expect(recordingExcerpt({ source: 'Matrix (see notes)', taperNotes }, true)).toBe(
      'Betty Board with AUD splices'
    );
  });

  it('keeps a change of mics between sets and stops before the first track', () => {
    const changes = 'Set I Source: Neumann U89 > DAT\nSet II: Schoeps MK4 > Lunatec V2';
    expect(recordingExcerpt({ taperNotes: changes + '\n01 Set 1 Intro\n02 Free' }, false)).toBe(
      changes
    );
  });

  it('keeps named credits before a disc heading without leaving empty contact lines', () => {
    const taperNotes =
      'Taped by Alex (alex@example.org)\nemail: alex@example.org\n- Mixed by pat@example.org\nDisc I / Set 1\n01. Intro';
    expect(recordingExcerpt({ taperNotes }, false)).toBe('Taped by Alex');
  });

  it('keeps numbered inputs in a matrix recording', () => {
    const taperNotes = 'Source: DSBD/DAUD Matrix\n1) DSBD\n2) Neumann U87 > Sonosax SX-M2 > DAP1';
    expect(recordingExcerpt({ taperNotes }, false)).toBe(taperNotes);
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
