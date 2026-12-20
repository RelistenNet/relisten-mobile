import colors from 'tailwindcss/colors';
import { Stack, useLocalSearchParams } from 'expo-router';
import { PropsWithChildren } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { List as ListContentLoader } from 'react-content-loader/native';
import RenderHtml from 'react-native-render-html';
import { ItemSeparator } from '@/relisten/components/item_separator';
import { RelistenText } from '@/relisten/components/relisten_text';
import {
  recordingDescription,
  recordingProvider,
} from '@/relisten/components/source/recording_notes';
import {
  RecordingOverview,
  RecordingText,
  SourceLink,
} from '@/relisten/components/source/source_components';
import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';
import { useFullShowWithSelectedSource } from '@/relisten/realm/models/show_repo';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { showVenueLabel } from '@/relisten/util/venue_route';

function Section({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <View className="pb-5">
      <ItemSeparator />
      <RelistenText accessibilityRole="header" className="pb-2 pt-4 text-xl font-semibold">
        {title}
      </RelistenText>
      {children}
    </View>
  );
}

export default function Page() {
  const { showUuid, sourceUuid } = useLocalSearchParams<{ showUuid: string; sourceUuid: string }>();
  const { width } = useWindowDimensions();
  const scrollProps = usePlayerBottomScrollViewProps();
  const {
    results: { isNetworkLoading },
    show,
    artist,
    selectedSource: source,
  } = useFullShowWithSelectedSource(showUuid, sourceUuid, { exactSource: true });

  const header = (
    <Stack.Screen
      options={{ title: 'Recording details', headerBackButtonDisplayMode: 'minimal' }}
    />
  );
  if (!source) {
    return (
      <View className="w-full p-4">
        {header}
        {isNetworkLoading ? (
          <ListContentLoader
            backgroundColor={RelistenBlue[800]}
            foregroundColor={RelistenBlue[700]}
          />
        ) : (
          <RelistenText>This recording is no longer available.</RelistenText>
        )}
      </View>
    );
  }

  const provider = recordingProvider(source.links(), source.upstreamIdentifier);
  const otherLinks = source.links().filter((link) => link.url !== provider.url);
  const venue = show && showVenueLabel(show);
  const notes = source.taperNotes?.trim();
  const description = recordingDescription(source);

  return (
    <>
      {header}
      <ScrollView className="flex-1" {...scrollProps}>
        <View className="px-4 pb-5 pt-3">
          <View
            className="flex-row flex-wrap items-baseline justify-between"
            style={{ columnGap: 12 }}
          >
            <RelistenText accessibilityRole="header" className="text-2xl font-bold">
              {artist?.name}
            </RelistenText>
            <RelistenText className="font-semibold text-gray-300">
              {show?.displayDate ?? source.displayDate}
            </RelistenText>
          </View>
          {!!venue && <RelistenText className="pt-1 text-gray-300">{venue}</RelistenText>}
          <RecordingOverview source={source} variant="details" />
          {!!notes && (
            <Section title="Taper notes">
              <RecordingText text={notes} />
            </Section>
          )}
          {!!description && (
            <Section title={provider.isArchive ? 'Archive.org description' : 'Description'}>
              <RenderHtml
                contentWidth={width - 32}
                source={{ html: description }}
                enableCSSInlineProcessing={false}
                defaultTextProps={{ selectable: true }}
                baseStyle={{ color: 'white', fontSize: 16, lineHeight: 23, whiteSpace: 'pre' }}
                tagsStyles={{
                  a: { color: colors.gray[300], textDecorationLine: 'underline' },
                  p: { marginTop: 0 },
                }}
              />
            </Section>
          )}
          {otherLinks.map((link) => (
            <SourceLink key={link.url} url={link.url} label={link.label} />
          ))}
        </View>
      </ScrollView>
    </>
  );
}
