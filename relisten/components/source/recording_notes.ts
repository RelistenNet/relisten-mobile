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
      provider === 'phish.in'
        ? 'Phish.in'
        : provider === 'archive.org'
          ? 'Internet Archive'
          : provider,
    isArchive: provider === 'archive.org',
    identifier,
  };
}

// Archive descriptions mix HTML, literal newlines and plain-text signal chains.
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

export const excerptLineLimit = 7;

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
  return recordingLabel.test(line) || credit.test(line) || signalChain(line);
}

function startsSetlist(line: string) {
  // Keep "Set II Source: ..." and "Set II: Schoeps MK4 > DAT" with the first rig.
  return (firstTrack.test(line) || setHeading.test(line)) && !recordingLine(line);
}

type NoteFields = Pick<Source, 'source' | 'lineage' | 'taperNotes' | 'description'>;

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

/** Only choose where to start reading. A note never replaces supplied metadata. */
export function recordingExcerpt(source: NoteFields, isArchive: boolean) {
  const seeNotes = /\bsee (?:notes|info file)\b/i;
  const referenced = seeNotes.test(source.source ?? '') || seeNotes.test(source.lineage ?? '');
  const hasDetails = source.source?.trim() || source.lineage?.trim();
  if (hasDetails && !referenced) return;

  const notes = source.taperNotes?.trim();
  // Phish.in's description can be Phish.net setlist commentary.
  const raw = notes || (isArchive && source.description);
  if (!raw) return;

  const lines = plainText(raw)
    .split(/\r\n?|\n/)
    .map(previewLine);
  // "See notes" usually points to a short summary before the technical history.
  const summary = referenced && !!notes;
  const start = summary ? 0 : lines.findIndex(recordingLine);
  if (start < 0 && !notes) return;

  const preview: string[] = [];
  for (let i = Math.max(start, 0); i < lines.length && preview.length < excerptLineLimit; i++) {
    const line = lines[i];
    if (!line) {
      if (summary && preview.length) break;
      continue;
    }
    if (startsSetlist(line)) break;
    preview.push(line);
  }
  return preview.join(summary ? ' ' : '\n') || undefined;
}
