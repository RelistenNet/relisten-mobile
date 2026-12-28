import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import { RelistenText } from '@/relisten/components/relisten_text';
import { useRelistenPlayerCurrentTrack } from '@/relisten/player/relisten_player_queue_hooks';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { isRelistenTabGroupSegment, RelistenNavigationProvider } from '@/relisten/util/routes';
import { trackTitle } from '@/relisten/util/track_title';
import { MaterialIcons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { Platform, ScrollView, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import colors from 'tailwindcss/colors';
import { type PlayerActionId, usePlayerActions } from './player_actions_menu';
import { usePlayerPresentation } from './player_presentation';
import { useShareTrack } from './share_track';
import { TrackNavigationProvider } from './track_navigation';

export default function PlayerTrackSheet() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const { closePlayer } = usePlayerPresentation();
  const track = useRelistenPlayerCurrentTrack()?.sourceTrack;
  const shareTrack = useShareTrack();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const notes = track ? trackTitle(track).notes : [];

  return (
    <>
      <Stack.Screen options={{ title: 'Track Details', headerBackVisible: false }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Close track details"
          icon={nativeMenuIcons.close}
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
      {track && (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            accessibilityLabel={`Share ${track.title}`}
            icon={nativeMenuIcons.share}
            onPress={() => void shareTrack(track)}
          />
        </Stack.Toolbar>
      )}
      <ScrollView
        style={{ flex: 1, backgroundColor: RelistenBlue[900] }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: (Platform.OS === 'ios' ? headerHeight : 0) + 12,
          paddingBottom: insets.bottom + 16,
        }}
      >
        <RelistenText accessibilityRole="header" className="text-2xl font-bold">
          {track?.title ?? 'Nothing playing'}
        </RelistenText>
        {notes.length > 0 && (
          <RelistenText selectable className="mt-1 text-lg text-gray-200">
            {notes.join('\n\n')}
          </RelistenText>
        )}
        {track && (
          <RelistenNavigationProvider
            groupSegment={tab && isRelistenTabGroupSegment(tab) ? tab : '(artists)'}
          >
            <TrackNavigationProvider beforeNavigate={closePlayer}>
              <TrackActions />
            </TrackNavigationProvider>
          </RelistenNavigationProvider>
        )}
      </ScrollView>
    </>
  );
}

function TrackActions() {
  const { actions, handleAction } = usePlayerActions();

  function selectAction(id: PlayerActionId) {
    // Let the sheet dismiss before presenting another one over the player.
    router.back();
    requestIdleCallback(() => handleAction(id));
  }

  return (
    <>
      {actions.map((section) => (
        <View key={section.id} className="mt-5">
          <RelistenText
            accessibilityRole="header"
            className="mb-1 text-sm font-semibold uppercase tracking-widest text-relisten-blue-200"
          >
            {section.title}
          </RelistenText>
          {section.subactions?.map((action) => (
            <TouchableOpacity
              key={action.id}
              accessibilityLabel={action.title}
              accessibilityRole="button"
              className="min-h-[48px] flex-row items-center border-b border-white/10 py-2"
              onPress={() => selectAction(action.id as PlayerActionId)}
            >
              <RelistenText className="flex-1 text-lg">{action.title}</RelistenText>
              <MaterialIcons name="chevron-right" size={20} color={colors.gray[400]} />
            </TouchableOpacity>
          ))}
        </View>
      ))}
    </>
  );
}
