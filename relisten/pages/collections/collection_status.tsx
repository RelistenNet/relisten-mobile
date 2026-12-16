import { ActivityIndicator, View } from 'react-native';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { RelistenText } from '@/relisten/components/relisten_text';
import type { NetworkBackedResults } from '@/relisten/realm/network_backed_results';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';

export function CollectionStatus({ results }: { results: NetworkBackedResults<unknown> }) {
  const online = useShouldMakeNetworkRequests();
  return (
    <View className="flex-1 items-center justify-center gap-4 px-4">
      {results.isNetworkLoading ? (
        <ActivityIndicator />
      ) : (
        <>
          <RelistenText>
            {online
              ? 'Could not load this collection.'
              : 'Connect to the internet to browse collections.'}
          </RelistenText>
          <RelistenButton onPress={() => results.refresh(true)}>Try again</RelistenButton>
        </>
      )}
    </View>
  );
}
