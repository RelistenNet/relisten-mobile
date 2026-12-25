import { RelistenText } from '@/relisten/components/relisten_text';

export function TrackNotes({ notes }: { notes: string[] }) {
  if (!notes.length) return null;

  return (
    <RelistenText className="pb-2 text-gray-400" style={{ fontSize: 12.5 }}>
      {notes.join('\n')}
    </RelistenText>
  );
}
