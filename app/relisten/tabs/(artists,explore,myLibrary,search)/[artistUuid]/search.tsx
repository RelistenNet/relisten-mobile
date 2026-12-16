import { useLocalSearchParams } from 'expo-router';
import { useArtist } from '@/relisten/realm/models/artist_repo';
import { SearchTabScreen } from '@/relisten/search/ui/search_tab_screen';
import { ListLoadingIndicator } from '@/relisten/components/relisten_section_list';
import { NonIdealState } from '@/relisten/components/non_ideal_state';

export default function ArtistSearch() {
  const { artistUuid } = useLocalSearchParams<{ artistUuid: string }>();
  const result = useArtist(artistUuid);
  if (!result.data) {
    if (result.isNetworkLoading) return <ListLoadingIndicator />;
    return (
      <NonIdealState
        title="Artist unavailable"
        description="Couldn’t load this artist."
        actionText="Try again"
        onAction={() => result.refresh(true)}
      />
    );
  }

  return <SearchTabScreen initialArtist={result.data} />;
}
