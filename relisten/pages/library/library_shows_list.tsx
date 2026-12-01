import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenSectionData } from '@/relisten/components/relisten_section_list';
import { ShowFilterKey, ShowListContainer, useShowFilters } from '@/relisten/components/shows_list';
import { Show } from '@/relisten/realm/models/show';
import { useDownloadedShows } from '@/relisten/realm/models/artist_repo';
import type Realm from 'realm';
import { useLibraryShowCatalogUuids } from '@/relisten/realm/root_services';
import { useQuery } from '@/relisten/realm/schema';
import { aggregateBy } from '@/relisten/util/group_by';
import { logTabRootDebug } from '@/relisten/util/profile_logging';
import { useFocusEffect } from 'expo-router';
import { type ReactElement, useCallback, useEffect, useMemo, useReducer } from 'react';
import { View } from 'react-native';
import plur from 'plur';
import { SectionHeader } from '@/relisten/components/section_header';

/**
 * Every show in My Library, grouped by artist, with the show list's sorts and
 * filters. `header` scrolls above the filter bar, so My Library's other
 * sections sit on top of the list.
 */
export function LibraryShowsList({ header }: { header?: ReactElement }) {
  const libraryShowUuids = useLibraryShowCatalogUuids();
  // Look up only the library's shows by their indexed UUIDs; this root stays
  // mounted and re-renders on focus, so scanning every cached show is costly.
  const libraryShows = useQuery(
    Show,
    (rows) => rows.filtered('uuid IN $0', [...libraryShowUuids]),
    [libraryShowUuids]
  );

  return (
    <ShowsByArtistList
      results={libraryShows}
      revision={libraryShowUuids}
      header={header}
      title={(count) => `${count} ${plur('Show', count)} in My Library`}
      persistenceKey="myLibrary/shows"
      nonIdealState={{
        title: 'No Shows in Library',
        description:
          'After you tap the heart icon to add shows to your library, they will show up here.',
      }}
    />
  );
}

/**
 * Every show with a downloaded track, for My Library's Downloaded mode: what
 * plays without a connection, whether or not it is saved to the library.
 */
export function DownloadedShowsList({ header }: { header?: ReactElement }) {
  const downloadedShows = useDownloadedShows();

  return (
    <ShowsByArtistList
      results={downloadedShows}
      header={header}
      title={(count) => `${count} Downloaded ${plur('Show', count)}`}
      persistenceKey="myLibrary/downloaded"
      nonIdealState={{
        title: 'No Downloaded Shows',
        description: 'Download a show from its page to play it without a connection.',
      }}
    />
  );
}

/**
 * Shows grouped by artist under a count header, with the show list's sorts and
 * filters. `revision` is anything besides the results that changes which shows
 * they hold, such as the library index.
 */
function ShowsByArtistList({
  results,
  revision,
  header,
  title,
  persistenceKey,
  nonIdealState,
}: {
  results: Realm.Results<Show>;
  revision?: unknown;
  header?: ReactElement;
  title: (count: number) => string;
  persistenceKey: string;
  nonIdealState: { title: string; description: string };
}) {
  const showFilters = useShowFilters();
  const [focusRevision, refreshAfterFocus] = useReducer((count: number) => count + 1, 0);

  useFocusEffect(
    useCallback(() => {
      // Tab roots are frozen while another tab or a pushed detail screen is
      // active. Re-read on focus because React can suppress the render that
      // accompanied a Realm notification while this tree froze.
      refreshAfterFocus();
    }, [])
  );

  // Realm Results have a stable identity, so the focus revision and `revision`
  // are listed explicitly. React Compiler can then see why this array must be
  // rebuilt.
  const shows = useMemo(() => [...results], [results, focusRevision, revision]);

  const showsByArtist = useMemo<RelistenSectionData<Show>>(() => {
    const showsByArtistUuid = aggregateBy(shows, (s) => s.artistUuid);

    return Object.keys(showsByArtistUuid)
      .sort((a, b) => {
        const artistA = showsByArtistUuid[a][0].artist;
        const artistB = showsByArtistUuid[b][0].artist;

        return artistA.name.localeCompare(artistB.name);
      })
      .map((artistUuid) => {
        const artistShows = showsByArtistUuid[artistUuid];
        return {
          sectionTitle: artistShows[0].artist.name,
          data: artistShows,
        };
      });
  }, [shows]);
  const listExtraData = useMemo(() => ({ focusRevision, revision }), [focusRevision, revision]);

  useEffect(() => {
    logTabRootDebug(`${persistenceKey} mount`);

    return () => {
      logTabRootDebug(`${persistenceKey} unmount`);
    };
  }, [persistenceKey]);

  return (
    <RefreshContextProvider>
      <ShowListContainer
        data={showsByArtist}
        extraData={listExtraData}
        ListHeaderComponent={
          <View>
            {header}
            <View className="pt-4">
              <SectionHeader title={title(shows.length)} />
            </View>
          </View>
        }
        filterOptions={{ persistence: { key: persistenceKey } }}
        // Hide the "My Library" filter: these lists already decide what's in them.
        filters={showFilters.filter((sf) => sf.persistenceKey !== ShowFilterKey.Library)}
        nonIdealState={{ noData: nonIdealState }}
      />
    </RefreshContextProvider>
  );
}
