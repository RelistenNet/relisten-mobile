import { describe, expect, it } from 'vitest';
import { cleanTrackTitle, trackTitle } from './track_title';

describe('taper annotations', () => {
  it('lists each medley explanation once without adding symbols missing from the title', () => {
    const title = 'Funkytown > Homecoming King > Funkytown';
    const cover = { marker: '@', text: 'Lipps Inc.', start: 9, length: 0 };
    const guests = {
      marker: '!',
      text: 'Henry Brothers on Cello and Violin',
      start: 39,
      length: 0,
    };
    const result = trackTitle({ title, footnotes: [cover, { ...cover, start: 39 }, guests] });
    expect(result.notes).toEqual(['Lipps Inc.', 'Henry Brothers on Cello and Violin']);
    expect(result.clean).toBe(title);
  });

  it('identifies the explained marker when a printed neighbor is unresolved', () => {
    const guest = { marker: '*', text: 'w/ Wil Blades - Organ', start: 18, length: 1 };
    const unresolved = { marker: '#', text: null, start: 19, length: 1 };
    const result = trackTitle({ title: 'No More Okey Doke *#', footnotes: [guest, unresolved] });
    expect(result.notes).toEqual(['* w/ Wil Blades - Organ']);
    expect(
      trackTitle({ title: 'Melanie*', footnotes: [{ ...guest, start: 7, text: null }] }).notes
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
    expect(cleanTrackTitle(track)).toBe('\uD83C\uDFB6 A & B >');
    expect(cleanTrackTitle({ title })).toBe(title);
  });
});
