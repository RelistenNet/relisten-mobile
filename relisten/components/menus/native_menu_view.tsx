import {
  MenuView as ExpoMenuView,
  type MenuAction,
  type MenuComponentProps,
  type MenuComponentRef,
} from '@expo/ui/community/menu';
import {
  MenuView as ReactNativeMenuView,
  type MenuAction as ReactNativeMenuAction,
} from '@react-native-menu/menu';
import { useMemo, useState } from 'react';
import { type AccessibilityRole, Platform, Pressable, View } from 'react-native';

export type { MenuAction, MenuComponentProps, NativeActionEvent } from '@expo/ui/community/menu';

const IOS_MENU_ICON_COLOR = '#f8fafc';
const IOS_DESTRUCTIVE_MENU_ICON_COLOR = '#ff453a';

function reactNativeMenuAction(action: MenuAction): ReactNativeMenuAction {
  const imageColor =
    action.imageColor ??
    (action.attributes?.destructive ? IOS_DESTRUCTIVE_MENU_ICON_COLOR : IOS_MENU_ICON_COLOR);

  return {
    attributes: action.attributes,
    displayInline: action.displayInline,
    id: action.id,
    image: typeof action.image === 'string' ? action.image : undefined,
    imageColor,
    state: action.state,
    subactions: action.subactions?.map(reactNativeMenuAction),
    title: action.title,
    titleColor: action.titleColor,
  };
}

type NativeMenuViewProps = MenuComponentProps & {
  accessibilityHint?: string;
  accessibilityLabel?: string;
  accessibilityRole?: AccessibilityRole;
};

export function NativeMenuView(props: NativeMenuViewProps) {
  return Platform.OS === 'android' ? <AndroidMenu {...props} /> : <IOSMenu {...props} />;
}

function IOSMenu({ actions, ...props }: NativeMenuViewProps) {
  const iosActions = useMemo(() => actions.map(reactNativeMenuAction), [actions]);
  return <ReactNativeMenuView actions={iosActions} themeVariant="dark" {...props} />;
}

function showMenu(menu: MenuComponentRef | null) {
  menu?.show();
}

// Expo measures each Compose host before drawing, even for a closed menu. Keep the
// trigger in the row's normal layout and mount just the open popup at its lower edge.
function AndroidMenu({
  accessibilityHint,
  accessibilityLabel,
  accessibilityRole = 'button',
  children,
  style,
  testID,
  shouldOpenOnLongPress,
  onCloseMenu,
  ...props
}: NativeMenuViewProps) {
  const [open, setOpen] = useState(false);
  const show = () => setOpen(true);
  return (
    <Pressable
      accessible
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityRole}
      style={style}
      testID={testID}
      onPress={shouldOpenOnLongPress ? undefined : show}
      onLongPress={shouldOpenOnLongPress ? show : undefined}
    >
      {children}
      {open && (
        <ExpoMenuView
          {...props}
          ref={showMenu}
          colorScheme="dark"
          style={{ position: 'absolute', left: 0, bottom: 0 }}
          onCloseMenu={() => {
            setOpen(false);
            onCloseMenu?.();
          }}
        >
          <View style={{ width: 1, height: 1 }} />
        </ExpoMenuView>
      )}
    </Pressable>
  );
}
