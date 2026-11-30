import { DownloadedArtistListItem } from '@/relisten/components/artist_rows';
import {
  RelistenSectionData,
  RelistenSectionList,
} from '@/relisten/components/relisten_section_list';
import { ScrollScreen } from '@/relisten/components/screens/ScrollScreen';
import { DownloadedEmptyState } from '@/relisten/pages/library/downloaded_empty_state';
import { Artist } from '@/relisten/realm/models/artist';
import {
  useDownloadedArtistMetadataMap,
  useDownloadedArtists,
} from '@/relisten/realm/models/artist_repo';
import { useMemo } from 'react';

const NO_DOWNLOADS = { shows: 0, sources: 0 };

/**
 * Library › Downloads › Shows: every artist with a downloaded track, with how
 * many of their shows and sources are on this device. It reads only Realm, so
 * it works the same with or without a connection.
 */
export default function DownloadedArtistsPage() {
  const artists = useDownloadedArtists();
  const sortedArtists = useMemo(
    () => [...artists].sort((a, b) => a.sortName.localeCompare(b.sortName)),
    [artists]
  );
  const metadataByArtist = useDownloadedArtistMetadataMap(sortedArtists);
  const data = useMemo<RelistenSectionData<Artist>>(
    () => [{ data: sortedArtists }],
    [sortedArtists]
  );

  if (sortedArtists.length === 0) {
    return <DownloadedEmptyState />;
  }

  return (
    <ScrollScreen>
      <RelistenSectionList
        data={data}
        extraData={metadataByArtist}
        renderItem={({ item }) => (
          <DownloadedArtistListItem
            artist={item}
            metadata={metadataByArtist.get(item.uuid) ?? NO_DOWNLOADS}
          />
        )}
      />
    </ScrollScreen>
  );
}
