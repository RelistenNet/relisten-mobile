import { MaterialIcons } from '@expo/vector-icons';
import { View } from 'react-native';
import { NativeMenuView, type MenuAction } from '@/relisten/components/menus/native_menu_view';
import { RelistenText } from '@/relisten/components/relisten_text';

export type SortOption<T extends string = string> = {
  title: T;
  image: MenuAction['image'];
};

type SortMenuProps<T extends SortOption> = {
  groups: readonly (readonly T[])[];
  value: T['title'];
  onChange: (value: T) => void;
};

export function SortMenu<T extends SortOption>({ groups, value, onChange }: SortMenuProps<T>) {
  const actions = groups.flatMap((group, index): MenuAction[] => {
    const items = group.map(
      ({ title, image }): MenuAction => ({
        id: title,
        title,
        image,
        state: title === value ? 'on' : 'off',
      })
    );
    // Android inline groups add a divider on both sides, so only wrap alternating groups.
    return index % 2 === 0
      ? items
      : [{ title: '', id: `group-${index}`, displayInline: true, subactions: items }];
  });

  return (
    <NativeMenuView
      accessibilityRole="button"
      accessibilityLabel={`Sort: ${value}`}
      actions={actions}
      onPressAction={({ nativeEvent }) => {
        const choice = groups.flat().find(({ title }) => title === nativeEvent.event);
        if (choice) onChange(choice);
      }}
    >
      <View accessible={false} className="mr-3 min-h-[44px] flex-row items-center gap-1">
        <RelistenText numberOfLines={2} className="shrink text-gray-300">
          Sort: <RelistenText className="font-bold">{value}</RelistenText>
        </RelistenText>
        <MaterialIcons name="keyboard-arrow-down" size={18} color="white" />
      </View>
    </NativeMenuView>
  );
}

export function SortDivider() {
  return <View className="mr-3 h-6 w-px bg-white/20" />;
}
