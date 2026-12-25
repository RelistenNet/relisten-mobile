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
  // Stable sort keeps simultaneous insertions in the taper's order.
  return ordered.sort((a, b) => a.start - b.start);
}

export function trackTitle({ title, footnotes }: Track) {
  const parts: (string | Footnote)[] = [];
  const explanations: Footnote[] = [];
  let clean = '';
  let cursor = 0;
  let lastStart = -1;

  function literal(end: number) {
    if (end <= cursor) return;
    const text = title.slice(cursor, end);
    parts.push(text);
    clean += text;
  }

  for (const note of footnotes?.length ? validFootnotes(title, footnotes) : []) {
    const { start, length, marker, text } = note;
    // A zero-width insertion can share the start of a printed marker.
    if (start < cursor && (length || start !== lastStart)) continue;
    literal(start);
    parts.push(note);
    if (text?.trim() && !explanations.some((n) => n.marker === marker && n.text === text)) {
      explanations.push(note);
    }
    cursor = Math.max(cursor, start + length);
    lastStart = start;
  }
  literal(title.length);
  return { parts, clean, explanations };
}

export function cleanTrackTitle(track: Track) {
  return track.footnotes?.length ? trackTitle(track).clean : track.title;
}
