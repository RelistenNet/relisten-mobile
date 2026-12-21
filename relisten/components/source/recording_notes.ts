import { recordingKind } from '@/relisten/realm/models/recording_kind';
import { Parser } from 'htmlparser2';
import type { SourceRecording } from '@/relisten/realm/models/catalog';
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

/** Preserve the original HTML for rendering, but skip a second copy of the taper notes. */
export function recordingDescription({
  taperNotes,
  description,
}: Pick<Source, 'taperNotes' | 'description'>) {
  if (!description?.trim()) return;
  // Matching visible text can still contain a link to a contributor or another tape.
  if (/<a\b[^>]*\bhref\s*=/i.test(description)) return description;
  const text = plainText(description).replace(/\s+/g, ' ');
  if (!text || text === taperNotes?.trim().replace(/\s+/g, ' ')) return;
  return description;
}

type Recording = Partial<Pick<SourceRecording, 'type' | 'equipment' | 'micPosition' | 'mix'>> & {
  issues?: Iterable<string>;
};
type NoteFields = Pick<
  Source,
  'source' | 'lineage' | 'taper' | 'transferrer' | 'taperNotes' | 'description'
> &
  Partial<Pick<Source, 'isSoundboard' | 'upstreamIdentifier'>>;

function fallbackExcerpt(notes?: string, archiveDescription?: string) {
  const raw = notes?.trim() || archiveDescription;
  if (!raw) return;
  const lines = plainText(raw)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const start = lines.findIndex((line) =>
    /^(?:source|lineage|taper|location|transfer|equipment|d?sbd|aud)\s*[:>]|^(?:recorded|taped|transferred) by\b|\b(?:soundboard|audience) (?:recording|restoration)\b/i.test(
      line
    )
  );
  if (start < 0 && !notes?.trim()) return;
  const excerpt = [];
  for (const line of lines.slice(Math.max(0, start))) {
    if (/^(?:set\s*(?:list|one|two|[ivx]+|\d+)|disc\s+\w+|encore|0?1[. ]|[-=_*]{5})/i.test(line))
      break;
    const cleaned = line.replace(/[<(]?[\w.+%-]+@[\w.-]+\.[a-z]{2,}[>)]?/gi, '').trim();
    if (cleaned && !/(?:^e-?mail|\bby):?$/i.test(cleaned)) excerpt.push(cleaned);
    if (excerpt.length === 5) break;
  }
  return excerpt.join('\n') || undefined;
}

export function recordingPreview(
  source: NoteFields,
  isArchive: boolean,
  recording?: Recording | null
) {
  const kind = recordingKind(recording?.type, source);
  const description = isArchive ? source.description : undefined;
  const fields: [string, string][] = [];
  function add(label: string, value?: string | null) {
    if (value?.trim() && value.trim().toLowerCase() !== 'unknown')
      fields.push([label, value.trim()]);
  }
  // Equipment and placement often repeat part of the published source chain.
  function additional(value?: string | null, equipment?: string | null) {
    if (!value?.trim()) return;
    const chain = [source.source, source.lineage, equipment].join('\n').toLowerCase();
    if (!chain.includes(value.trim().toLowerCase())) return value;
  }

  add('Taper', source.taper);
  add('Transfer', source.transferrer);
  add('Source', source.source);
  add('Equipment', additional(recording?.equipment));
  add('Position', additional(recording?.micPosition, recording?.equipment));
  add('Lineage', source.lineage);
  add('Mix', recording?.mix);
  const issues = new Set(Array.from(recording?.issues ?? [], cleanNote).filter(Boolean));
  add('Issues', [...issues].join('\n'));

  // Taper notes often repeat the source chain or individual defects verbatim.
  const excerpt = fields.length ? undefined : fallbackExcerpt(source.taperNotes, description);
  const notes =
    fields.length && source.taperNotes
      ? plainText(source.taperNotes)
          .split('\n')
          .map(cleanNote)
          .filter(
            (line) =>
              line &&
              !issues.has(line) &&
              !fields.some(([label, value]) => line === value || line === label + ': ' + value)
          )
          .join('\n')
      : undefined;
  return { kind, fields, excerpt, notes };
}

function cleanNote(line: string) {
  return line.trim().replace(/^(?:(?:notes?|defect):\s*)?[-*\u2013\u2014]*\s*/i, '');
}
