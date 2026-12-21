import Flex from '@/relisten/components/flex';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { RelistenText } from '@/relisten/components/relisten_text';
import { SubtitleText } from '@/relisten/components/row_subtitle';
import { DisappearingHeaderScreen } from '@/relisten/components/screens/disappearing_title_screen';
import { ShowListContainer, ShowListItem } from '@/relisten/components/shows_list';
import { Show } from '@/relisten/realm/models/show';
import { RecentShowTabs, useRankedShows } from '@/relisten/realm/models/shows/ranked_shows_repo';
import { ListRenderItem } from '@shopify/flash-list';
import dayjs from 'dayjs';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { tw } from '@/relisten/util/tw';

export default function Page() {
  const navigation = useNavigation();
  const { artistUuid } = useLocalSearchParams<{ artistUuid: string }>();
  const [activeTab, setActiveTab] = useState(RecentShowTabs.Performed);
  const results = useRankedShows(artistUuid, activeTab);

  useEffect(() => {
    navigation.setOptions({
      title: 'Recent Shows',
    });
  }, []);

  const showListRenderItem: ListRenderItem<Show> = ({ item: show }) => {
    return (
      <ShowListItem show={show}>
        {activeTab === RecentShowTabs.Updated && (
          <>
            <SubtitleText>Updated {dayjs(show.updatedAt).format('LLL')}</SubtitleText>
          </>
        )}
      </ShowListItem>
    );
  };

  const shows = useMemo(() => [{ data: results.data }], [results.data]);

  return (
    <RefreshContextProvider networkBackedResults={results}>
      <DisappearingHeaderScreen
        ScrollableComponent={ShowListContainer}
        ListHeaderComponent={<RecentHeader activeTab={activeTab} setActiveTab={setActiveTab} />}
        data={shows}
        renderItem={showListRenderItem}
        // filtering is provided by realm/the API response
        filtering={false}
        extraData={{ activeTab }}
      />
    </RefreshContextProvider>
  );
}

interface RecentHeaderProps {
  activeTab: RecentShowTabs;
  setActiveTab: React.Dispatch<React.SetStateAction<RecentShowTabs>>;
}

const RecentHeader = ({ activeTab, setActiveTab }: RecentHeaderProps) => {
  return (
    <>
      <RelistenText className="w-full py-2 text-center text-4xl font-bold text-white">
        Recent Shows
      </RelistenText>
      <Flex cn="m-2 rounded-sm">
        <RelistenButton
          cn={tw('flex-1 rounded-none rounded-l-md', {
            'bg-relisten-blue-600': activeTab === RecentShowTabs.Performed,
          })}
          onPress={() => setActiveTab(RecentShowTabs.Performed)}
        >
          Performed
        </RelistenButton>
        <RelistenButton
          cn={tw('flex-1 rounded-none rounded-r-md', {
            'bg-relisten-blue-600': activeTab === RecentShowTabs.Updated,
          })}
          onPress={() => setActiveTab(RecentShowTabs.Updated)}
        >
          Updated
        </RelistenButton>
      </Flex>
    </>
  );
};
