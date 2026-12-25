import { Stack, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { ListLoadingIndicator } from '@/relisten/components/list_loading_indicator';
import { LoadNotice, RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenFlatList } from '@/relisten/components/relisten_flat_list';
import { RelistenText } from '@/relisten/components/relisten_text';
import { useSourceTextFiles } from '@/relisten/realm/models/source_repo';

export default function SourceTextFiles() {
  const { sourceUuid } = useLocalSearchParams<{ sourceUuid: string }>();
  const results = useSourceTextFiles(sourceUuid);
  const { data, errors, isNetworkLoading } = results;

  return (
    <RefreshContextProvider networkBackedResults={results}>
      <Stack.Screen
        options={{ title: 'Original text files', headerBackButtonDisplayMode: 'minimal' }}
      />
      <RelistenFlatList
        data={(data ?? []).map((file, index) => ({ ...file, id: String(index) }))}
        pullToRefresh
        ListHeaderComponent={errors && data?.length ? <LoadNotice hasRows /> : undefined}
        ListEmptyComponent={
          isNetworkLoading ? (
            <ListLoadingIndicator />
          ) : !data || errors ? (
            <LoadNotice />
          ) : (
            <RelistenText className="p-4">No text files for this recording.</RelistenText>
          )
        }
        renderItem={({ item }) => (
          <View className="gap-4 p-4">
            <RelistenText selectable accessibilityRole="header" className="text-lg font-semibold">
              {item.name}
            </RelistenText>
            <RelistenText selectable className="font-mono">
              {item.text}
            </RelistenText>
          </View>
        )}
      />
    </RefreshContextProvider>
  );
}
