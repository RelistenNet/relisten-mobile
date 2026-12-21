import { ListLoadingIndicator } from '@/relisten/components/list_loading_indicator';
import { NonIdealState } from '@/relisten/components/non_ideal_state';
import { RelistenText } from '@/relisten/components/relisten_text';
import { SectionHeader } from '@/relisten/components/section_header';
import { ExploreTray } from '@/relisten/pages/explore/explore_tray';
import {
  formatListeners,
  formatShowCount,
  spokenListeners,
  type LiveArtist,
} from '@/relisten/pages/explore/live_listeners';
import { ItemSeparator } from '@/relisten/components/item_separator';
import { ListRow } from '@/relisten/components/list_row';
import { Artist } from '@/relisten/realm/models/artist';
import { useGroupSegment } from '@/relisten/util/routes';
import { Link } from 'expo-router';
import { Fragment } from 'react';
import { LiveShowCard } from '@/relisten/pages/explore/live_show_card';
import { useLiveListeners } from '@/relisten/pages/explore/use_live_listeners';
import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';
import { ScrollView, View } from 'react-native';

/**
 * Everyone listening now, grouped by artist: each artist's total sits in its
 * header and each show's count on its card.
 */
export default function LivePage() {
  const scrollProps = usePlayerBottomScrollViewProps({});
  const { live, loading, failed, offline, retry } = useLiveListeners('full');

  if (!live && offline) {
    return (
      <NonIdealState
        icon="cloud-off"
        title="You're offline"
        description="Live listening needs a connection."
      />
    );
  }

  if (failed) {
    return (
      <NonIdealState
        icon="error-outline"
        title="Couldn't load who's listening"
        description="Check your connection and try again."
        actionText="Try Again"
        onAction={retry}
      />
    );
  }

  return (
    <ScrollView {...scrollProps}>
      {loading && (
        <View className="py-8">
          <ListLoadingIndicator layout="show" />
        </View>
      )}

      {live && (
        <View
          className="flex-row flex-wrap items-baseline px-4 py-4"
          accessible
          accessibilityLabel={`${spokenListeners(live.listeners)} to about ${live.showCount.toLocaleString()} shows`}
        >
          <RelistenText className="pr-2 text-3xl font-bold">
            {formatListeners(live.listeners)}
          </RelistenText>
          <RelistenText className="text-lg text-gray-400">
            listening to {formatShowCount(live.showCount)}
          </RelistenText>
        </View>
      )}

      {live?.artists
        .filter(({ shows }) => shows.length > 0)
        .map(({ artist, listeners, shows }) => (
          <View key={artist.uuid}>
            <SectionHeader
              className="flex-row items-center justify-between"
              accessible
              accessibilityRole="header"
              accessibilityLabel={`${artist.name}, ${spokenListeners(listeners)}`}
            >
              <RelistenText className="flex-1 text-m font-bold" numberOfLines={1}>
                {artist.name}
              </RelistenText>
              <RelistenText className="pl-2 text-m font-bold">
                {formatListeners(listeners)} listening
              </RelistenText>
            </SectionHeader>
            <ExploreTray>
              {shows.map((show) => (
                <LiveShowCard key={show.sourceUuid} show={show} showArtist={false} />
              ))}
            </ExploreTray>
          </View>
        ))}

      <MoreArtists artists={live?.artists.filter(({ shows }) => shows.length === 0) ?? []} />
    </ScrollView>
  );
}

/**
 * Artists people are on whose shows didn't make the summary's 50-show list.
 * Each row opens the artist.
 */
function MoreArtists({ artists }: { artists: LiveArtist<Artist>[] }) {
  const group = useGroupSegment();

  if (artists.length === 0) {
    return null;
  }

  return (
    <View>
      <SectionHeader title="More Artists" />
      {artists.map(({ artist, listeners }, index) => (
        <Fragment key={artist.uuid}>
          {index > 0 && <ItemSeparator />}
          <Link
            href={{
              pathname: `/relisten/tabs/${group}/[artistUuid]/`,
              params: { artistUuid: artist.uuid },
            }}
            asChild
          >
            <ListRow
              title={artist.name}
              subtitle={`${formatListeners(listeners)} listening`}
              accessibilityLabel={`${artist.name}, ${spokenListeners(listeners)}`}
            />
          </Link>
        </Fragment>
      ))}
    </View>
  );
}
