import { DisclosureIndicator } from '@/relisten/components/disclosure_indicator';
import colors from 'tailwindcss/colors';
import { Link, Stack, useLocalSearchParams } from 'expo-router';
import { PropsWithChildren } from 'react';
import { ScrollView, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { ListLoadingIndicator } from '@/relisten/components/list_loading_indicator';
import { RefreshContextProvider, LoadNotice } from '@/relisten/components/refresh_context';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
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
import { showVenueLabel } from '@/relisten/components/venue_presenters';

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
    results,
    show,
    artist,
    selectedSource: source,
  } = useFullShowWithSelectedSource(showUuid, sourceUuid, { exactSource: true });

  const online = useShouldMakeNetworkRequests();
  const header = (
    <Stack.Screen
      options={{ title: 'Recording details', headerBackButtonDisplayMode: 'minimal' }}
    />
  );
  if (!source) {
    return (
      <View className="w-full p-4">
        {header}
        {results.isNetworkLoading ? (
          <ListLoadingIndicator layout="recording" />
        ) : !online || results.errors ? (
          <RefreshContextProvider networkBackedResults={results}>
            <LoadNotice />
          </RefreshContextProvider>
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
        {results.errors && (
          <RefreshContextProvider networkBackedResults={results}>
            <LoadNotice hasRows />
          </RefreshContextProvider>
        )}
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
          <ItemSeparator />
          <Link href="./text-files" asChild>
            <TouchableOpacity
              accessibilityRole="link"
              className="min-h-[44px] flex-row items-center justify-between gap-3 py-3"
            >
              <RelistenText className="shrink text-lg font-semibold text-relisten-blue-200">
                Original text files
              </RelistenText>
              <RelistenText className="text-gray-400">
                <DisclosureIndicator />
              </RelistenText>
            </TouchableOpacity>
          </Link>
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
