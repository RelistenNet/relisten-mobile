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

const recordingLabel =
  /^[-* ]*(?:set (?:\d+|[ivx]+) )?(?:source|location|taper|transfer|lineage|recording info|equipment|mic(?:s| location)?)(?:\s*[:>-]|$)/i;
const credit =
  /^(?:taped|recorded|transferred|transfer|audience recording)(?: and transferred)? by\b/i;
const setHeading = /^(?:set (?:one|two|three|\d+|i{1,3})|disc (?:one|1)|encore)\s*[:/-]?$/i;

function recordingLine(line: string) {
  if (recordingLabel.test(line) || credit.test(line)) return true;
  // A chain without a label needs some equipment evidence. Setlists use '>' too.
  return (
    line.includes('>') &&
    /\d/.test(line) &&
    !/^(set|disc|encore)\s/i.test(line) &&
    /\b(ots|fob|dfc|dat|wav|sbd|flac|microphones?)\b|\d+\/\d+|[a-z]\d\w*\s*>/i.test(line)
  );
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
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const start = lines.findIndex(recordingLine);
  if (!notes && start < 0) return;

  const first = referenced && notes ? 0 : Math.max(start, 0);
  const block = lines.slice(first, first + (referenced && notes ? 1 : 7));
  const end = block.findIndex((line, i) => i > 0 && setHeading.test(line));
  const preview = block.slice(0, end < 0 ? undefined : end).join('\n');
  // Keep contact details out of the compact list. The original is available in Details.
  return preview.replace(/[<(]?[\w.+%-]+@[\w.-]+\.[a-z]{2,}[>)]?/gi, '').trim();
}
