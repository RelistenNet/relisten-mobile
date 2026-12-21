import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { ScrollView, View } from 'react-native';
import Plur from '@/relisten/components/plur';
import { RelistenText } from '@/relisten/components/relisten_text';
import { ShowCard, ShowCardLoader } from '@/relisten/components/show_card';
import { Artist } from '@/relisten/realm/models/artist';
import { Show } from '@/relisten/realm/models/show';
import { useShowsByMomentum } from '@/relisten/realm/models/shows/shows_by_momentum_repo';
import { useTodayShows } from '@/relisten/realm/models/shows/today_shows_repo';

export function ArtistShowTrays({ artists }: { artists: Artist[] }) {
  const ids = artists.map((artist) => artist.uuid);
  const today = useTodayShows(ids);
  const { refresh, ...popular } = useShowsByMomentum(ids);
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) refresh(false);
      focused.current = true;
    }, [refresh])
  );

  const features = artists[0]?.features();
  const showArtist = artists.length > 1;

  function tray(title: React.ReactNode, shows: readonly Show[], loading: boolean) {
    if (!shows.length && !loading) return null;
    return (
      <View className="mb-2">
        <View className="px-4 pb-2">
          <RelistenText className="text-m font-bold">{title}</RelistenText>
        </View>
        <ScrollView horizontal className="pb-2 pl-3">
          {shows.length ? (
            shows.map((show) => <ShowCard key={show.uuid} show={show} showArtist={showArtist} />)
          ) : (
            <ShowCardLoader
              showArtist={showArtist}
              showVenue={!!(features?.per_source_venues || features?.per_show_venues)}
            />
          )}
        </ScrollView>
      </View>
    );
  }

  return (
    <>
      {tray(
        today.data.length ? (
          <>
            <Plur word="show" count={today.data.length} /> on this day
          </>
        ) : (
          'Shows on this day'
        ),
        [...today.data],
        today.isNetworkLoading && today.reserveTray
      )}
      {tray('Popular and trending shows', popular.data, popular.isNetworkLoading)}
    </>
  );
}
