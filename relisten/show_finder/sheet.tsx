import type { PropsWithChildren } from 'react';
import { Modal, Platform, StyleSheet, Pressable, ScrollView, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  ScreenStack,
  ScreenStackHeaderLeftView,
  ScreenStackHeaderRightView,
  ScreenStackItem,
} from 'react-native-screens';
import { MaterialIcons } from '@expo/vector-icons';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { RelistenText } from '@/relisten/components/relisten_text';

type SheetProps = PropsWithChildren<{
  title: string;
  onClose: () => void;
  apply?: () => void;
  disabled?: boolean;
  onShow?: () => void;
  height?: number;
}>;

// A local stack keeps the navigation bar and any nested picker in the same
// lifetime as the draft. No callbacks or catalog data cross route boundaries.
export function FinderSheet({
  title,
  onClose,
  apply,
  disabled,
  onShow,
  height = 0.92,
  children,
}: SheetProps) {
  const ios = Platform.OS === 'ios';
  const stack = (
    <ScreenStack style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* iOS presents the sheet over the first screen in the stack. */}
      {ios && (
        <ScreenStackItem
          screenId="base"
          activityState={1}
          headerConfig={{ hidden: true }}
          pointerEvents="none"
        />
      )}
      <ScreenStackItem
        stackPresentation={ios ? 'formSheet' : 'push'}
        sheetAllowedDetents={[height]}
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
          // Native bar button items are iOS only.
          children: Platform.OS === 'android' && [
            <ScreenStackHeaderLeftView key="close">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={onClose}
                hitSlop={12}
              >
                <MaterialIcons name="close" color="white" size={24} />
              </Pressable>
            </ScreenStackHeaderLeftView>,
            apply && (
              <ScreenStackHeaderRightView key="apply">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Apply"
                  disabled={disabled}
                  onPress={apply}
                  hitSlop={12}
                >
                  <MaterialIcons name="check" color={disabled ? 'gray' : 'white'} size={24} />
                </Pressable>
              </ScreenStackHeaderRightView>
            ),
          ],
        }}
      >
        {/* Like RN Modal, isolate this screen's list from the form that opened it. */}
        <ScrollView.Context.Provider value={null}>
          <GestureHandlerRootView style={{ flex: 1 }}>{children}</GestureHandlerRootView>
        </ScrollView.Context.Provider>
      </ScreenStackItem>
    </ScreenStack>
  );
  // Android stacks fill their parent, which may be a single row inside a form.
  return ios ? (
    stack
  ) : (
    <Modal onRequestClose={onClose} animationType="slide">
      {stack}
    </Modal>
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
