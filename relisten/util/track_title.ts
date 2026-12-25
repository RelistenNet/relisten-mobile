import type { TrackFootnoteResource as Footnote } from '@/relisten/api/catalog/resources';

type Track = { title: string; footnotes?: ArrayLike<Footnote> };

// Offsets address the original UTF-16 string. A marker cannot split a surrogate pair.
function boundary(title: string, index: number) {
  return !(title.charCodeAt(index) >= 0xdc00 && title.charCodeAt(index) <= 0xdfff);
}

export function validFootnotes(title: string, notes: ArrayLike<Footnote>) {
  const ordered: Footnote[] = [];
  for (const note of Array.from(notes)) {
    if (!note || typeof note.marker !== 'string' || !note.marker.trim()) continue;
    const { start, length, marker, text } = note;
    if (
      (text === null || typeof text === 'string') &&
      Number.isInteger(start) &&
      Number.isInteger(length) &&
      start >= 0 &&
      length >= 0 &&
      start + length <= title.length &&
      boundary(title, start) &&
      boundary(title, start + length) &&
      (!length || title.slice(start, start + length) === marker)
    ) {
      // Snapshot embedded Realm fields before a refresh can replace the list.
      ordered.push({ start, length, marker, text });
    }
  }
  // Keep the API order for notes at the same offset.
  return ordered.sort((a, b) => a.start - b.start);
}

/** The setlist keeps the original title. Only compact playback strips printed markers. */
export function trackTitle({ title, footnotes }: Track) {
  const notes: string[] = [];
  let clean = '';
  let cursor = 0;
  let lastStart = -1;

  if (!footnotes?.length) return { clean: title, notes };
  for (const { start, length, marker, text } of validFootnotes(title, footnotes)) {
    if (start < cursor && (length || start !== lastStart)) continue;
    if (length) {
      clean += title.slice(cursor, start);
      cursor = start + length;
      lastStart = start;
    }
    if (text?.trim()) {
      // Prefix an explanation only when its marker is visible in the title.
      const line = length ? `${marker} ${text}` : text;
      if (!notes.includes(line)) notes.push(line);
    }
  }
  return { clean: clean + title.slice(cursor), notes };
}

export function cleanTrackTitle(track: Track) {
  return track.footnotes?.length ? trackTitle(track).clean : track.title;
}
