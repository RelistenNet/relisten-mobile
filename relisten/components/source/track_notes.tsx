import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Text, TouchableOpacity } from 'react-native';
import { RelistenText } from '@/relisten/components/relisten_text';
import { RelistenBlue } from '@/relisten/relisten_blue';
import type { trackTitle } from '@/relisten/util/track_title';

type Title = ReturnType<typeof trackTitle>;

export function AnnotatedTitle({ title }: { title: Title }) {
  return title.parts.map((part, index) =>
    typeof part === 'string' ? (
      part
    ) : (
      <Text key={index} style={{ color: RelistenBlue[200], fontWeight: '700' }}>
        {part.marker}
      </Text>
    )
  );
}

export function TrackNotesButton({
  trackUuid,
  title,
  showLabel,
}: {
  trackUuid: string;
  title: Title;
  showLabel?: boolean;
}) {
  if (!title.explanations.length) return null;

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`Track notes for ${title.clean}`}
      className={
        showLabel
          ? 'min-h-[44px] flex-row items-center gap-2 self-start'
          : 'h-11 w-11 items-center justify-center'
      }
      onPress={() => router.push({ pathname: '/relisten/track-notes', params: { trackUuid } })}
    >
      <Ionicons name="information-circle-outline" size={22} color={RelistenBlue[200]} />
      {showLabel && (
        <RelistenText className="shrink font-semibold text-relisten-blue-200">
          Track notes
        </RelistenText>
      )}
    </TouchableOpacity>
  );
}
