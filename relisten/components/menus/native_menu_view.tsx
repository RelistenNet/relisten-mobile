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
import { type Ref, useMemo } from 'react';
import { type AccessibilityRole, Platform } from 'react-native';

export type {
  MenuAction,
  MenuComponentProps,
  MenuComponentRef,
  NativeActionEvent,
} from '@expo/ui/community/menu';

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
  /** Android only: lets a caller open the menu with `show()`. */
  ref?: Ref<MenuComponentRef>;
};

export function NativeMenuView({ actions, children, ref, ...props }: NativeMenuViewProps) {
  const iosActions = useMemo(
    () => (Platform.OS === 'ios' ? actions.map(reactNativeMenuAction) : undefined),
    [actions]
  );

  if (Platform.OS === 'ios') {
    return (
      <ReactNativeMenuView actions={iosActions!} themeVariant="dark" {...props}>
        {children}
      </ReactNativeMenuView>
    );
  }

  return (
    <ExpoMenuView actions={actions} ref={ref} colorScheme="dark" {...props}>
      {children}
    </ExpoMenuView>
  );
}
