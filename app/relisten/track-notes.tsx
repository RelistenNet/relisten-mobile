import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { Platform, ScrollView, useWindowDimensions, View } from 'react-native';
import { ItemSeparator } from '@/relisten/components/item_separator';
import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import { RelistenText } from '@/relisten/components/relisten_text';
import { AnnotatedTitle } from '@/relisten/components/source/track_notes';
import { SourceTrack } from '@/relisten/realm/models/source_track';
import { useObject } from '@/relisten/realm/schema';
import { trackTitle } from '@/relisten/util/track_title';

export default function TrackNotesSheet() {
  const { trackUuid } = useLocalSearchParams<{ trackUuid: string }>();
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const headerHeight = useHeaderHeight();
  const track = useObject(SourceTrack, trackUuid);
  const title = track && trackTitle(track);
  return (
    <View className="flex-1" style={{ paddingTop: Platform.OS === 'ios' ? headerHeight : 0 }}>
      <Stack.Screen options={{ title: 'Track notes' }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Close"
          icon={nativeMenuIcons.close}
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 48 }}
      >
        {title?.explanations.length ? (
          <>
            <RelistenText selectable accessibilityRole="header" className="pb-4 text-2xl font-bold">
              <AnnotatedTitle title={title} />
            </RelistenText>
            {title.explanations.map(({ marker, text }, index) => (
              <View key={index}>
                <ItemSeparator />
                <View className="flex-row items-baseline gap-3 py-4">
                  <RelistenText
                    className="text-center text-lg font-bold text-relisten-blue-200"
                    style={{ minWidth: 28 * fontScale, maxWidth: '30%' }}
                  >
                    {marker}
                  </RelistenText>
                  <RelistenText selectable className="flex-1 text-lg">
                    {text}
                  </RelistenText>
                </View>
              </View>
            ))}
          </>
        ) : (
          <RelistenText>Track notes are unavailable.</RelistenText>
        )}
      </ScrollView>
    </View>
  );
}
