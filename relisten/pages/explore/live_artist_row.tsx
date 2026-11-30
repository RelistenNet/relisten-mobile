import { ListRow } from '@/relisten/components/list_row';
import { formatListeners, type LiveArtist } from '@/relisten/pages/explore/live_listeners';
import { Artist } from '@/relisten/realm/models/artist';
import { ShowLink } from '@/relisten/util/push_show';
import { useGroupSegment } from '@/relisten/util/routes';
import { Link } from 'expo-router';

/**
 * An artist people are listening to now, opening the show most of them are on
 * so a tap joins in. Without a top show it opens the artist.
 */
export function LiveArtistRow({ live }: { live: LiveArtist<Artist> }) {
  const group = useGroupSegment();
  const { artist, topShow } = live;
  const subtitle = [
    `${formatListeners(live.listeners)} listening`,
    topShow?.displayDate,
    topShow?.venueName,
    topShow?.isOnThisDay ? 'On this day' : undefined,
  ]
    .filter(Boolean)
    .join(' · ');

  if (!topShow) {
    return (
      <Link
        href={{
          pathname: `/relisten/tabs/${group}/[artistUuid]/`,
          params: { artistUuid: artist.uuid },
        }}
        asChild
      >
        <ListRow title={artist.name} subtitle={subtitle} />
      </Link>
    );
  }

  return (
    <ShowLink show={{ artist, showUuid: topShow.showUuid, sourceUuid: topShow.sourceUuid }} asChild>
      <ListRow title={artist.name} subtitle={subtitle} />
    </ShowLink>
  );
}
