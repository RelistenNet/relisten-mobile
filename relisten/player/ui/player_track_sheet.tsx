import { RelistenText } from '@/relisten/components/relisten_text';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { MaterialIcons } from '@expo/vector-icons';
import BottomSheet, {
  BottomSheetBackdrop,
  type BottomSheetBackdropProps,
  BottomSheetScrollView,
} from '@gorhom/bottom-sheet';
import { useRef, useState } from 'react';
import { Modal, Platform, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type PlayerActionId, usePlayerActions } from './player_actions_menu';

function TrackBackdrop(props: BottomSheetBackdropProps) {
  return (
    <BottomSheetBackdrop {...props} accessible={false} appearsOnIndex={0} disappearsOnIndex={-1} />
  );
}

type TrackSheetProps = {
  title: string;
  notes: string[];
  onShare: () => void;
  onClose: () => void;
};

export function PlayerTrackSheet({ title, notes, onShare, onClose }: TrackSheetProps) {
  const { actions, handleAction } = usePlayerActions();
  const sheet = useRef<BottomSheet>(null);
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(true);
  const pending = useRef<() => void>(undefined);
  const close = () => sheet.current?.close();

  // On iOS, wait for the modal to leave before presenting another sheet.
  function dismissThen(action: () => void) {
    if (pending.current) return;
    pending.current = action;
    close();
  }

  function finish() {
    const action = pending.current;
    pending.current = undefined;
    onClose();
    action?.();
  }

  return (
    <Modal transparent visible={visible} onRequestClose={close} onDismiss={finish}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <BottomSheet
          ref={sheet}
          accessible={false}
          enablePanDownToClose
          backdropComponent={TrackBackdrop}
          backgroundStyle={{ backgroundColor: RelistenBlue[900] }}
          handleIndicatorStyle={{ backgroundColor: '#ffffff66' }}
          maxDynamicContentSize={height * 0.82}
          onClose={Platform.OS === 'ios' ? () => setVisible(false) : finish}
        >
          <BottomSheetScrollView
            contentContainerStyle={{ paddingBottom: insets.bottom + 16, paddingHorizontal: 20 }}
          >
            <View className="flex-row items-center">
              <RelistenText accessibilityRole="header" className="flex-1 text-2xl font-bold">
                {title}
              </RelistenText>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`Share ${title}`}
                className="h-11 w-11 items-center justify-center"
                onPress={() => dismissThen(onShare)}
              >
                <MaterialIcons
                  color="white"
                  name={Platform.OS === 'ios' ? 'ios-share' : 'share'}
                  size={21}
                />
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityLabel="Close track details"
                accessibilityRole="button"
                className="h-11 w-11 items-center justify-center"
                onPress={close}
              >
                <MaterialIcons name="close" color="white" size={24} />
              </TouchableOpacity>
            </View>
            {notes.length > 0 && (
              <RelistenText selectable className="text-lg text-gray-200">
                {notes.join('\n\n')}
              </RelistenText>
            )}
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
                    onPress={() => dismissThen(() => handleAction(action.id as PlayerActionId))}
                  >
                    <RelistenText className="flex-1 text-lg">{action.title}</RelistenText>
                    <MaterialIcons name="chevron-right" size={20} color="#94a3b8" />
                  </TouchableOpacity>
                ))}
              </View>
            ))}
          </BottomSheetScrollView>
        </BottomSheet>
      </GestureHandlerRootView>
    </Modal>
  );
}

const previewStyle = { fontSize: 12.5 };

export function TrackNotesPreview({ text }: { text: string }) {
  const [overflow, setOverflow] = useState(false);

  return (
    <View className="pb-3">
      {/* iOS only reports visible lines. Measure a second line at the full row width. */}
      <RelistenText
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        className="absolute inset-x-0 top-0 opacity-0"
        style={previewStyle}
        numberOfLines={2}
        onTextLayout={({ nativeEvent }) => setOverflow(nativeEvent.lines.length > 1)}
      >
        {text}
      </RelistenText>
      <View className="justify-center">
        <RelistenText
          className={overflow ? 'mr-6 text-gray-400' : 'text-gray-400'}
          style={previewStyle}
          numberOfLines={1}
        >
          {text}
        </RelistenText>
        {overflow && (
          <MaterialIcons
            name="chevron-right"
            size={18}
            color={RelistenBlue[200]}
            style={{ position: 'absolute', right: 0 }}
          />
        )}
      </View>
    </View>
  );
}
