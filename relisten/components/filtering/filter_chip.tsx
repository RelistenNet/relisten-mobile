import { MaterialIcons } from '@expo/vector-icons';
import type { PropsWithChildren } from 'react';
import { Pressable } from 'react-native';
import { RelistenText } from '../relisten_text';
import { tw } from '@/relisten/util/tw';

export function FilterChip({
  children,
  selected,
  onPress,
  accessibilityLabel,
  icon,
}: PropsWithChildren<{
  selected?: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
  icon?: 'edit' | 'close';
}>) {
  return (
    <Pressable
      className={tw(
        'mr-3 flex-row items-center rounded-lg border p-1 px-2',
        selected ? 'border-transparent bg-relisten-blue-600' : 'border-relisten-blue-600/30'
      )}
      style={({ pressed }) => (pressed ? { opacity: 0.85 } : undefined)}
      hitSlop={{ top: 9, bottom: 9 }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      onPress={onPress}
    >
      <RelistenText className="shrink text-base font-bold">{children}</RelistenText>
      {icon && <MaterialIcons name={icon} size={16} color="white" style={{ marginLeft: 5 }} />}
    </Pressable>
  );
}
