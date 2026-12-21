import { View } from 'react-native';
import { ListLoadingIndicator } from '@/relisten/components/relisten_section_list';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { RelistenText } from '@/relisten/components/relisten_text';
import type { NetworkBackedResults } from '@/relisten/realm/network_backed_results';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';

export function CollectionStatus({
  results,
  rows,
  shows,
}: {
  results: NetworkBackedResults<unknown>;
  rows?: number;
  shows?: boolean;
}) {
  const online = useShouldMakeNetworkRequests();
  if (results.isNetworkLoading)
    return <ListLoadingIndicator rows={rows} layout={shows ? 'show' : 'compact'} />;

  return (
    <View className="flex-1 items-center justify-center gap-4 px-4">
      <RelistenText>
        {online
          ? 'Could not load this collection.'
          : 'Connect to the internet to browse collections.'}
      </RelistenText>
      <RelistenButton onPress={() => results.refresh(true)}>Try again</RelistenButton>
    </View>
  );
}
