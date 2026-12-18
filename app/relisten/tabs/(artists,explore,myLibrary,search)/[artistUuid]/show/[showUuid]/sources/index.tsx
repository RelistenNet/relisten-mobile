import { ItemSeparator } from '@/relisten/components/item_separator';
import { RefreshContextProvider, useRefreshContext } from '@/relisten/components/refresh_context';
import { RelistenText } from '@/relisten/components/relisten_text';
import { DisappearingHeaderScreen } from '@/relisten/components/screens/disappearing_title_screen';
import { Show } from '@/relisten/realm/models/show';
import { useFullShowWithSelectedSource } from '@/relisten/realm/models/show_repo';
import { Source } from '@/relisten/realm/models/source';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { memo } from '@/relisten/util/memo';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, type FC } from 'react';
import { List as ListContentLoader } from 'react-content-loader/native';
import { Animated, ScrollViewProps, TouchableOpacity, View } from 'react-native';
import Plur from '@/relisten/components/plur';
import { recordingProvider } from '@/relisten/components/source/recording_notes';
import { SourceSummary } from '@/relisten/components/source/source_components';
import colors from 'tailwindcss/colors';
import { SourceTrackSucceededIndicator } from '@/relisten/components/source/source_track_offline_indicator';
import { ShowLink, ShowRedirect } from '@/relisten/util/push_show';
import { Artist } from '@/relisten/realm/models/artist';
import { useSourceHasOfflineTracks } from '@/relisten/realm/root_services';
import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';
import { useFavorite } from '@/relisten/library/favorite_hooks';

export default function Page() {
  const navigation = useNavigation();
  const { showUuid, sourceUuid } = useLocalSearchParams<{
    showUuid: string;
    sourceUuid?: string;
  }>();

  const { results, show, artist, sources, selectedSource } = useFullShowWithSelectedSource(
    showUuid,
    sourceUuid ?? 'initial'
  );

  useEffect(() => {
    navigation.setOptions({
      title: show?.displayDate,
    });
  }, [show]);

  if (sources.length === 1) {
    return (
      <ShowRedirect
        show={{
          artist: artist!,
          showUuid: show.uuid,
          sourceUuid: sources[0].uuid,
        }}
      />
    );
  }

  return (
    <RefreshContextProvider
      networkBackedResults={results}
      extraRefreshingConsideration={() => !selectedSource}
    >
      <DisappearingHeaderScreen
        ScrollableComponent={SourcesList}
        show={show}
        sources={sources}
        selectedUuid={sourceUuid}
        artist={artist!}
      />
    </RefreshContextProvider>
  );
}

const SourcesList = ({
  show,
  sources,
  selectedUuid,
  artist,
  ...props
}: {
  show: Show | undefined;
  artist: Artist;
  sources?: Source[];
  selectedUuid?: string;
} & ScrollViewProps) => {
  const { refreshing } = useRefreshContext();
  const playerBottomScrollViewProps = usePlayerBottomScrollViewProps({
    contentInsetAdjustmentBehavior: props.contentInsetAdjustmentBehavior,
    contentContainerStyle: props.contentContainerStyle,
    scrollIndicatorInsets: props.scrollIndicatorInsets,
  });

  if (refreshing || !show) {
    return (
      <View className="w-full p-4">
        <ListContentLoader
          backgroundColor={RelistenBlue[800]}
          foregroundColor={RelistenBlue[700]}
        />
      </View>
    );
  }

  return (
    <Animated.ScrollView style={{ flex: 1 }} {...props} {...playerBottomScrollViewProps}>
      <View className="w-full">
        <RelistenText className="w-full py-2 text-center text-4xl font-bold text-white">
          {show.displayDate}
        </RelistenText>
        <View
          className="flex-row flex-wrap items-baseline justify-center pb-3"
          style={{ columnGap: 16 }}
        >
          <RelistenText className="italic text-gray-300">{artist.name}</RelistenText>
          <RelistenText className="text-sm font-semibold">
            <Plur word="tape" count={show.sourceCount} />
          </RelistenText>
        </View>
      </View>
      <ItemSeparator />
      {sources?.map((source) => {
        return (
          <SourceDetail
            key={source.uuid}
            source={source}
            show={show}
            artist={artist}
            selected={source.uuid === selectedUuid}
          />
        );
      })}
    </Animated.ScrollView>
  );
};

export const SourceDetail: FC<{
  source: Source;
  show: Show;
  selected: boolean;
  artist: Artist;
}> = memo(({ show, source, artist, selected }) => {
  const hasOfflineTracks = useSourceHasOfflineTracks(source.uuid);
  const favorite = useFavorite('source', source.uuid);
  const { identifier, name } = recordingProvider(source.links(), source.upstreamIdentifier);
  const tapeLabel = [
    selected ? 'Selected tape, open tracklist' : 'Select tape',
    source.taper,
    source.humanizedDuration(),
    identifier || name,
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <View>
      <View
        className={
          selected
            ? 'border-l-2 border-relisten-blue-200 bg-relisten-blue-800/40 pl-3.5 pr-4'
            : 'px-4'
        }
      >
        <SourceSummary
          source={source}
          indicators={
            <>
              {favorite.isFavorite && (
                <MaterialCommunityIcons
                  name="cards-heart"
                  size={16}
                  color={colors.blue['200']}
                  accessibilityLabel="Favorite"
                />
              )}
              {hasOfflineTracks && <SourceTrackSucceededIndicator size={16} />}
            </>
          }
        >
          <ShowLink show={{ artist, showUuid: show.uuid, sourceUuid: source.uuid }} asChild>
            <TouchableOpacity
              className="ml-auto min-h-[44px] justify-center"
              accessibilityRole="link"
              accessibilityState={{ selected }}
              accessibilityLabel={tapeLabel}
            >
              <RelistenText
                className={selected ? 'font-semibold' : 'font-semibold text-relisten-blue-200'}
              >
                {selected ? '\u2713 Selected' : 'Select tape'}
              </RelistenText>
            </TouchableOpacity>
          </ShowLink>
        </SourceSummary>
      </View>
      <ItemSeparator />
    </View>
  );
});
