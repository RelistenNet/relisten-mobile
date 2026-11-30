import Flex from '@/relisten/components/flex';
import { FavoriteObjectButton } from '@/relisten/components/favorite_icon_button';
import Plur from '@/relisten/components/plur';
import { SubtitleRow, SubtitleText } from '@/relisten/components/row_subtitle';
import RowTitle from '@/relisten/components/row_title';
import {
  SectionedListItem,
  type SectionedListItemProps,
  type TouchableOpacityRef,
} from '@/relisten/components/sectioned_list_item';
import { SourceTrackSucceededIndicator } from '@/relisten/components/source/source_track_offline_indicator';
import { PopularityIndicator } from '@/relisten/components/popularity_indicator';
import { Artist } from '@/relisten/realm/models/artist';
import { ArtistMetadataSummary } from '@/relisten/realm/models/artist_repo';
import { useArtistHasOfflineTracks } from '@/relisten/realm/root_services';
import { useGroupSegment } from '@/relisten/util/routes';
import { Link } from 'expo-router';
import React from 'react';
import { useFilters } from '@/relisten/components/filtering/filters';
import { ArtistSortKey } from '@/relisten/components/artist_filters';

const ArtistPopularitySummary = ({
  artist,
  isTrendingSort,
}: {
  artist: Artist;
  isTrendingSort: boolean;
}) => {
  return (
    <PopularityIndicator
      popularity={artist.popularity?.snapshot()}
      isTrendingSort={isTrendingSort}
    />
  );
};

const ArtistRowActions = ({ artist }: { artist: Artist }) => {
  return (
    <Flex className="items-center gap-2">
      <FavoriteObjectButton object={artist} />
    </Flex>
  );
};

/**
 * The artist row itself, without its link: the artist lists wrap it in a
 * `Link`, and search passes its own `onPress`.
 */
export const ArtistRow = React.forwardRef<
  TouchableOpacityRef,
  SectionedListItemProps & {
    artist: Artist;
    metadata: ArtistMetadataSummary;
    isTrendingSort?: boolean;
    /** The favorite heart at the end; search leaves it off. */
    showFavorite?: boolean;
  }
>(({ artist, metadata, isTrendingSort = false, showFavorite = true, ...pressable }, ref) => {
  const hasOfflineTracks = useArtistHasOfflineTracks(artist.uuid);

  return (
    <SectionedListItem ref={ref} {...pressable}>
      <Flex cn="items-center justify-between" full>
        <Flex cn="flex-1 flex-col pr-3">
          <Flex cn="items-center">
            <Flex cn="flex-1 pr-2">
              <RowTitle>{artist.name}</RowTitle>
            </Flex>
            <Flex cn="flex-shrink-0 items-center">
              <ArtistPopularitySummary artist={artist} isTrendingSort={isTrendingSort} />
            </Flex>
          </Flex>
          <SubtitleRow cn="flex flex-row justify-between">
            <SubtitleText>
              <Plur word="show" count={metadata.shows} />
              {hasOfflineTracks && (
                <>
                  &nbsp;
                  <SourceTrackSucceededIndicator />
                </>
              )}
            </SubtitleText>
            <SubtitleText>
              <Plur word="tape" count={metadata.sources} />
            </SubtitleText>
          </SubtitleRow>
        </Flex>
        {showFavorite && <ArtistRowActions artist={artist} />}
      </Flex>
    </SectionedListItem>
  );
});

ArtistRow.displayName = 'ArtistRow';

const ArtistListItemLayout = React.forwardRef<
  TouchableOpacityRef,
  { artist: Artist; metadata: ArtistMetadataSummary; isTrendingSort: boolean }
>(({ artist, metadata, isTrendingSort }, ref) => {
  const groupSegment = useGroupSegment();

  return (
    <Link
      href={{
        pathname: `/relisten/tabs/${groupSegment}/[artistUuid]/`,
        params: {
          artistUuid: artist.uuid,
        },
      }}
      asChild
    >
      <ArtistRow ref={ref} artist={artist} metadata={metadata} isTrendingSort={isTrendingSort} />
    </Link>
  );
});

export const ArtistListItem = React.forwardRef<TouchableOpacityRef, { artist: Artist }>(
  ({ artist }, ref) => {
    const { filters } = useFilters<ArtistSortKey, Artist>();
    const isTrendingSort = filters.some(
      (filter) => filter.active && filter.persistenceKey === ArtistSortKey.Trending
    );
    const metadata: ArtistMetadataSummary = {
      shows: artist.showCount,
      sources: artist.sourceCount,
    };

    return (
      <ArtistListItemLayout
        artist={artist}
        metadata={metadata}
        isTrendingSort={isTrendingSort}
        ref={ref}
      />
    );
  }
);

/**
 * An artist in Library › Downloads. The counts cover downloaded shows and
 * sources only, and the row opens that artist's downloaded shows rather than
 * the catalog artist page.
 */
export const DownloadedArtistListItem = React.forwardRef<
  TouchableOpacityRef,
  { artist: Artist; metadata: ArtistMetadataSummary }
>(({ artist, metadata }, ref) => {
  return (
    <Link
      href={{
        pathname: '/relisten/tabs/(myLibrary)/downloaded/[artistUuid]',
        params: { artistUuid: artist.uuid },
      }}
      asChild
    >
      <ArtistRow ref={ref} artist={artist} metadata={metadata} />
    </Link>
  );
});

DownloadedArtistListItem.displayName = 'DownloadedArtistListItem';
