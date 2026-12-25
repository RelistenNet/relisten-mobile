import type { PropsWithChildren } from 'react';
import { Modal, Platform, StyleSheet, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { ScreenStack, ScreenStackItem } from 'react-native-screens';
import { MaterialIcons } from '@expo/vector-icons';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { RelistenText } from '@/relisten/components/relisten_text';

type SheetProps = PropsWithChildren<{
  title: string;
  onClose: () => void;
  apply?: () => void;
  disabled?: boolean;
  onShow?: () => void;
}>;

function AndroidSheet({ title, onClose, apply, disabled, onShow, children }: SheetProps) {
  // A Modal has its own window on Android. A ScreenStack here would have
  // no ReactRootView ancestor from which to get a fragment manager.
  return (
    <Modal onRequestClose={onClose} onShow={onShow} animationType="slide">
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: RelistenBlue[900] }}>
        <SafeAreaProvider>
          <SafeAreaView style={{ flex: 1 }}>
            <View className="h-14 flex-row items-center px-1">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={onClose}
                className="p-3"
              >
                <MaterialIcons name="close" color="white" size={24} />
              </Pressable>
              <RelistenText
                accessibilityRole="header"
                numberOfLines={1}
                className="flex-1 px-2 text-xl font-semibold"
              >
                {title}
              </RelistenText>
              {apply && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Apply"
                  disabled={disabled}
                  onPress={apply}
                  className="p-3"
                >
                  <MaterialIcons name="check" color={disabled ? 'gray' : 'white'} size={24} />
                </Pressable>
              )}
            </View>
            {children}
          </SafeAreaView>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </Modal>
  );
}

export function FinderSheet(props: SheetProps) {
  if (Platform.OS !== 'ios') {
    return <AndroidSheet {...props} />;
  }

  const { title, onClose, apply, disabled, onShow, children } = props;
  return (
    <ScreenStack style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* iOS presents the sheet over the first screen in the stack. */}
      <ScreenStackItem
        screenId="base"
        activityState={1}
        headerConfig={{ hidden: true }}
        pointerEvents="none"
      />
      <ScreenStackItem
        stackPresentation="formSheet"
        sheetAllowedDetents={[0.92]}
        sheetGrabberVisible
        onDismissed={onClose}
        onAppear={onShow}
        screenId="finder"
        style={StyleSheet.absoluteFill}
        activityState={2}
        contentStyle={{ flex: 1, backgroundColor: RelistenBlue[900] }}
        headerConfig={{
          title,
          titleColor: 'white',
          color: 'white',
          backgroundColor: RelistenBlue[900],
          hideBackButton: true,
          headerLeftBarButtonItems: [
            {
              type: 'button',
              icon: { type: 'sfSymbol', name: 'xmark' },
              accessibilityLabel: 'Close',
              onPress: onClose,
            },
          ],
          headerRightBarButtonItems: apply
            ? [
                {
                  type: 'button',
                  icon: { type: 'sfSymbol', name: 'checkmark' },
                  accessibilityLabel: 'Apply',
                  variant: 'done',
                  disabled,
                  onPress: apply,
                },
              ]
            : undefined,
        }}
      >
        {/* Like RN Modal, isolate this screen's list from the form that opened it. */}
        <ScrollView.Context.Provider value={null}>
          <GestureHandlerRootView style={{ flex: 1 }}>{children}</GestureHandlerRootView>
        </ScrollView.Context.Provider>
      </ScreenStackItem>
    </ScreenStack>
  );
}

export function Sheet({ children, error, ...props }: SheetProps & { error?: string }) {
  return (
    <FinderSheet {...props} disabled={!!error || props.disabled}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
        stickyHeaderIndices={error ? [0] : undefined}
        contentContainerStyle={{
          gap: 20,
          paddingHorizontal: 16,
          paddingTop: 16,
          paddingBottom: 60,
        }}
      >
        {error && (
          <View className="bg-relisten-blue-900 py-2">
            <RelistenText accessibilityLiveRegion="polite" className="text-orange-200">
              {error}
            </RelistenText>
          </View>
        )}
        {children}
      </ScrollView>
    </FinderSheet>
  );
}
