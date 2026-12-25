import { describe, expect, it } from 'vitest';
import { cleanTrackTitle, trackTitle } from './track_title';

describe('taper annotations', () => {
  it('inserts markers against the original medley and explains each marker and text once', () => {
    const title = 'Funkytown > Homecoming King > Funkytown';
    const cover = { marker: '@', text: 'Lipps Inc.', start: 9, length: 0 };
    const guests = {
      marker: '!',
      text: 'Henry Brothers on Cello and Violin',
      start: 39,
      length: 0,
    };
    const result = trackTitle({ title, footnotes: [cover, { ...cover, start: 39 }, guests] });
    expect(
      result.parts.map((part) => (typeof part === 'string' ? part : part.marker)).join('')
    ).toBe('Funkytown@ > Homecoming King > Funkytown@!');
    expect(result.explanations).toEqual([cover, guests]);
    expect(result.clean).toBe(title);
  });

  it('styles printed markers once, including unresolved markers', () => {
    const guest = { marker: '*', text: 'w/ Wil Blades - Organ', start: 18, length: 1 };
    const unresolved = { marker: '#', text: null, start: 19, length: 1 };
    const result = trackTitle({ title: 'No More Okey Doke *#', footnotes: [guest, unresolved] });
    expect(result.parts).toEqual(['No More Okey Doke ', guest, unresolved]);
    expect(result.explanations).toEqual([guest]);
    expect(
      trackTitle({ title: 'Melanie*', footnotes: [{ ...guest, start: 7, text: null }] })
        .explanations
    ).toEqual([]);
  });

  it('only removes validated spans from playback metadata, using UTF-16 offsets', () => {
    const title = '\uD83C\uDFB6 A & B** >';
    const marker = { marker: '**', text: null, start: 8, length: 2 };
    const track = {
      title,
      footnotes: [
        { ...marker, start: -1 },
        { ...marker, start: 1, length: 0 },
        { ...marker, start: 5 },
        marker,
        { ...marker, start: 9, marker: '* ' },
        { ...marker, start: 99 },
      ],
    };
    expect(trackTitle(track).parts).toEqual(['\uD83C\uDFB6 A & B', marker, ' >']);
    expect(cleanTrackTitle(track)).toBe('\uD83C\uDFB6 A & B >');
    expect(cleanTrackTitle({ title })).toBe(title);
  });
});
