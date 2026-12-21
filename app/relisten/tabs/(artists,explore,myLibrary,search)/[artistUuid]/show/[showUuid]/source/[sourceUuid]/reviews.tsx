import { LoadNotice, RefreshContextProvider } from '@/relisten/components/refresh_context';
import { ListLoadingIndicator } from '@/relisten/components/list_loading_indicator';
import { SourceReviewResource as SourceReview } from '@/relisten/api/catalog/resources';
import { RelistenFlatList } from '@/relisten/components/relisten_flat_list';
import { RelistenText } from '@/relisten/components/relisten_text';
import { ScrollScreen } from '@/relisten/components/screens/ScrollScreen';
import { useSourceReviews } from '@/relisten/realm/models/source_repo';
import { memo } from '@/relisten/util/memo';
import dayjs from 'dayjs';
import { Stack, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

export default function Page() {
  const { sourceUuid } = useLocalSearchParams();
  const results = useSourceReviews(sourceUuid as string);
  const { data } = results;
  const title = data ? `${data.length} Reviews` : 'Reviews';

  return (
    <RefreshContextProvider networkBackedResults={results}>
      <Stack.Screen options={{ title }} />
      <ScrollScreen>
        {results.isNetworkLoading ? (
          <ListLoadingIndicator />
        ) : !data ? (
          <LoadNotice />
        ) : (
          <RelistenFlatList
            data={data}
            pullToRefresh
            ListHeaderComponent={
              results.errors ? <LoadNotice hasRows={!!data.length} /> : undefined
            }
            ListEmptyComponent={
              results.errors ? undefined : (
                <RelistenText className="p-4">No reviews yet.</RelistenText>
              )
            }
            renderItem={({ item }) => <ReviewItem review={item} />}
            className="w-full flex-1"
          />
        )}
      </ScrollScreen>
    </RefreshContextProvider>
  );
}

const ReviewItem = memo(({ review }: { review: SourceReview }) => {
  return (
    <View className="p-4">
      {(review.rating || review.title) && (
        <View className="flex-row items-start justify-between gap-4 pb-1">
          {review.title && (
            <RelistenText className="min-w-0 flex-1 text-xl font-semibold">
              {review.title.trim()}
            </RelistenText>
          )}
          <RelistenText className="shrink-0">
            {review.rating ? `${review.rating}★` : ''}
          </RelistenText>
        </View>
      )}
      <View className="flex-row items-start justify-between gap-4 pb-2">
        {review.author && (
          <RelistenText className="min-w-0 flex-1 italic">{review.author.trim()}</RelistenText>
        )}
        <RelistenText className="shrink-0 text-gray-400">
          {dayjs(review.updated_at).format('LL')}
        </RelistenText>
      </View>
      <RelistenText selectable>{review.review.trim()}</RelistenText>
    </View>
  );
});
