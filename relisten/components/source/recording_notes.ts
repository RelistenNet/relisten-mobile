import { Parser } from 'htmlparser2';
import type { Link, Source } from '@/relisten/realm/models/source';

export function recordingProvider(
  links: Pick<Link, 'for_source' | 'provider' | 'url' | 'label'>[],
  upstreamIdentifier: string
) {
  // Older cached links have a numeric upstream ID instead of a provider name.
  const link = links.find((l) => l.for_source);
  const provider = link?.provider ?? link?.url.match(/^https?:\/\/(?:www\.)?([^/]+)/i)?.[1];
  const identifier = provider === 'phish.in' ? undefined : upstreamIdentifier;
  return {
    url: link?.url,
    label: identifier || link?.label || link?.url,
    name:
      provider === 'phish.in' ? 'Phish.in' : provider === 'archive.org' ? 'Archive.org' : provider,
    isArchive: provider === 'archive.org',
    identifier,
  };
}

// Archive.org descriptions mix HTML, literal newlines and plain-text signal chains.
function plainText(input: string) {
  let text = '';
  let hidden = false;
  new Parser({
    onopentag(tag) {
      if (tag === 'script' || tag === 'style') hidden = true;
      if (/^(br|p|div|li|tr|hr)$/.test(tag)) text += '\n';
    },
    onclosetag(tag) {
      if (tag === 'script' || tag === 'style') hidden = false;
      if (/^(p|div|li|tr)$/.test(tag)) text += '\n';
    },
    ontext(value) {
      if (!hidden) text += value;
    },
  }).end(input);
  return text.replace(/\u00a0/g, ' ').trim();
}

export type RecordingKind = 'MATRIX' | 'SBD' | 'AUD';

const matrixHeading =
  /^(?:source:\s*)?(?:(?:\d+ source|ultra|dvd-a [\d/]+|d?sbd(?:\s*[+/]\s*d?aud\d*)+|\d+ channel \w+)\s*)?(?:matrix|mtx)\b(?!\s*(?:\?|patch|splice))/i;
const inputLabel = /^(?:d?sbd|d?aud\d*|soundboard|audience)(?:\s*[:>]|$)/i;

// Compare mixes in the same order, preserving every named input and its actual share.
function mixLabel(heading: string) {
  const ratio = heading.match(/\(([^()]*%[^()]*)\)/)?.[1];
  if (!ratio) return;
  const parts = ratio
    .toUpperCase()
    .split(/\s*\/\s*/)
    .map((part) => part.trim().replace(/%\s*-?\s*/, '% '));
  if (parts.length < 2 || !parts.every((part) => /^\d+% (?:SBD|AUD\d*)$/.test(part))) return;
  return parts.sort((a, b) => Number(b.endsWith('SBD')) - Number(a.endsWith('SBD'))).join(' / ');
}

function recordingKind(
  source: NoteFields,
  primary: string,
  hasMatrix: boolean
): RecordingKind | undefined {
  const id = source.upstreamIdentifier ?? '';
  // A matrix can contain a board feed, or just multiple audience recordings.
  if (/\bmatrix\s*\?/i.test(primary)) return;
  if (hasMatrix || /[.-](?:mtx|matrix)(?:[.-]|$)/i.test(id)) return 'MATRIX';
  if (/\b(?:5\.1|surround|dts)\b/i.test(primary)) return;
  if (/^(?:source:\s*)?(?:d?aud|audience)\b/i.test(primary) || /\.aud[.-]/i.test(id)) return 'AUD';
  if (/^(?:source:\s*)?(?:d?sbd|soundboard)\b/i.test(primary)) return 'SBD';
  // Taper positions can mention the board as a landmark ("OTS at SBD").
  if (/\b(?:d?fob|ots)\b/i.test(primary)) return 'AUD';
  if (source.isSoundboard) return 'SBD';
}

const recordingLabel =
  /^[-* ]*(?:set (?:\d+|[ivx]+) )?(?:source|location|taper|transfer|lineage|recording info|equipment|mic(?:s| location)?)(?:\s*[:>-]|$)/i;
const credit =
  /^(?:taped|recorded|transferred|transfer|audience recording)(?: and transferred)? by\b/i;
const setHeading =
  /^[~*# -]*(?:set\s*list|(?:set|dis[ck])\s+(?:one|two|three|\d+|[ivx]+)|(?:afternoon|midnight) set|encore)\b/i;
// A matrix may list inputs as "1) DSBD", "2) Neumann U87 ...".
const firstTrack = /^(?:0?1\.|01)\s+/;

function signalChain(line: string) {
  // Setlists use '>' too. Look for a model number, format or recording position.
  return (
    line.includes('>') &&
    /\d/.test(line) &&
    /\b(ots|fob|dfc|dat|wav|sbd|flac|microphones?)\b|\d+\/\d+|[a-z]\d\w*\s*>/i.test(line)
  );
}

function recordingLine(line: string) {
  return (
    inputLabel.test(line) || recordingLabel.test(line) || credit.test(line) || signalChain(line)
  );
}

function startsSetlist(line: string) {
  // Keep "Set II Source: ..." and "Set II: Schoeps MK4 > DAT" with the first rig.
  return (firstTrack.test(line) || setHeading.test(line)) && !recordingLine(line);
}

type NoteFields = Pick<Source, 'source' | 'lineage' | 'taperNotes' | 'description'> &
  Partial<Pick<Source, 'isSoundboard' | 'upstreamIdentifier'>>;

/** Preserve the original HTML for rendering, but skip a second copy of the taper notes. */
export function recordingDescription({
  taperNotes,
  description,
}: Pick<NoteFields, 'taperNotes' | 'description'>) {
  if (!description?.trim()) return;
  // Matching visible text can still contain a link to a contributor or another tape.
  if (/<a\b[^>]*\bhref\s*=/i.test(description)) return description;
  const text = plainText(description).replace(/\s+/g, ' ');
  if (!text || text === taperNotes?.trim().replace(/\s+/g, ' ')) return;
  return description;
}

function previewLine(line: string) {
  const text = line.trim();
  if (/^(?:tech(?:nical)? )?notes:?$/i.test(text)) return '';
  if (!text.includes('@')) return text;

  // A contact address can be the entire credit. Keep names, skip empty labels.
  const cleaned = text.replace(/[<(]?[\w.+%-]+@[\w.-]+\.[a-z]{2,}[>)]?/gi, '').trim();
  return /(?:^e-?mail|\bby):?$/i.test(cleaned) ? '' : cleaned;
}

// The mix declaration and input chains can occur on opposite sides of a setlist.
export function recordingPreview(source: NoteFields, isArchive: boolean) {
  // Phish.in descriptions can be Phish.net show commentary.
  const notes = source.taperNotes?.trim();
  const raw = notes || (isArchive ? source.description : undefined);
  const lines = raw
    ? plainText(raw)
        .split(/\r\n?|\n/)
        .map(previewLine)
    : [];
  const field = source.source?.trim() ?? '';
  const matrix = lines.find((line) => matrixHeading.test(line));
  const primary =
    field ||
    lines.find((line) => inputLabel.test(line) || /^source:/i.test(line) || signalChain(line)) ||
    '';
  const kind = recordingKind(source, primary, matrixHeading.test(field) || !!matrix);
  const isMatrix = kind === 'MATRIX';
  const lineLimit = isMatrix ? 12 : 7;
  const excerpt = recordingExcerpt(source, lines, isMatrix, lineLimit);
  const mix =
    isMatrix && matrix && !field.includes(matrix) && !excerpt?.includes(matrix)
      ? mixLabel(matrix)
      : undefined;
  return { kind, mix, excerpt, lineLimit };
}

function recordingExcerpt(source: NoteFields, lines: string[], isMatrix: boolean, limit: number) {
  const seeNotes = /\bsee (?:notes|info file)\b/i;
  const referenced = seeNotes.test(source.source ?? '') || seeNotes.test(source.lineage ?? '');
  const hasDetails = source.source?.trim() || source.lineage?.trim();
  if (hasDetails && !referenced) return;

  // "See notes" usually points to a short summary before the technical history.
  const hasNotes = !!source.taperNotes?.trim();
  const summary = referenced && hasNotes;
  const start = summary ? 0 : lines.findIndex(recordingLine);
  if (start < 0 && !hasNotes) return;

  const preview: string[] = [];
  let pastSection = false;
  for (let i = Math.max(start, 0); i < lines.length && preview.length < limit; i++) {
    const line = lines[i];
    if (!line) {
      if (summary && preview.length) break;
      continue;
    }
    if (startsSetlist(line) || /^[-=_*]{5,}$/.test(line)) {
      if (!isMatrix) break;
      pastSection = true;
      continue;
    }
    // Later sections may repeat the entire source file or describe an additional input.
    if (pastSection) {
      if (!/^(?:d?sbd|d?aud\d*|taper|location):/i.test(line) && !credit.test(line)) continue;
      if (preview.includes(line)) continue;
    }
    if (preview.at(-1)?.endsWith('>') && !recordingLabel.test(line) && !inputLabel.test(line)) {
      preview[preview.length - 1] += ' ' + line;
    } else {
      preview.push(line);
    }
  }
  return preview.join(summary ? ' ' : '\n') || undefined;
}
