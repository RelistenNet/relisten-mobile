import { type PropsWithChildren, useState } from 'react';
import { Pressable, View, type TextInputProps } from 'react-native';
import { RelistenTextInput } from '@/relisten/components/relisten_text_input';
import { MaterialIcons } from '@expo/vector-icons';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { FilterChip } from '@/relisten/components/filtering/filter_chip';
import { ChoicePicker, type Choice, type ChoiceList } from './picker';

export function Group({
  title,
  children,
  hint,
}: PropsWithChildren<{ title: string; hint?: string }>) {
  return (
    <View style={{ gap: 12 }}>
      <Text className="font-semibold text-relisten-blue-200">{title}</Text>
      {children}
      {hint && <Text className="text-sm text-gray-300">{hint}</Text>}
    </View>
  );
}
export function Field({
  label,
  caption = label,
  ...props
}: TextInputProps & { label: string; caption?: string }) {
  return (
    <View style={{ gap: 6 }} className="min-w-0 flex-1">
      {!!caption && <Text className="text-sm font-semibold text-gray-300">{caption}</Text>}
      <RelistenTextInput
        accessibilityLabel={label}
        autoCorrect={false}
        selectTextOnFocus={
          props.keyboardType === 'number-pad' || props.keyboardType === 'decimal-pad'
        }
        placeholder="Any"
        className="min-h-[48px]"
        {...props}
      />
    </View>
  );
}
export function Options({
  labels,
  value,
  change,
}: {
  labels: string[];
  value: string;
  change: (label: string) => void;
}) {
  return (
    <View style={{ rowGap: 12 }} className="flex-row flex-wrap py-1">
      {labels.map((label) => (
        <FilterChip key={label} selected={value === label} onPress={() => change(label)}>
          {label}
        </FilterChip>
      ))}
    </View>
  );
}
export function PickField<T extends string>({
  title,
  choices,
  id,
  onChange,
  canClear = true,
}: {
  title: string;
  choices: ChoiceList<T>;
  id?: T;
  onChange: (choice?: Choice<T>) => void;
  canClear?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const name = id
    ? (choices.data.find((c) => c.id === id)?.name ?? 'Choose a replacement')
    : undefined;
  return (
    <>
      <PickButton
        title={title}
        name={name}
        onPress={() => setOpen(true)}
        onClear={canClear && name ? () => onChange() : undefined}
      />
      {open && (
        <ChoicePicker
          title={title}
          choices={choices}
          onClose={() => setOpen(false)}
          onPick={(c) => {
            setOpen(false);
            onChange(c);
          }}
        />
      )}
    </>
  );
}

export function PickButton({
  title,
  name,
  onPress,
  onClear,
}: {
  title: string;
  name?: string;
  onPress: () => void;
  onClear?: () => void;
}) {
  return (
    <View className="flex-row items-center">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, name].filter(Boolean).join(', ')}
        style={{ gap: 8 }}
        className="min-h-[48px] flex-1 flex-row items-center rounded-lg bg-relisten-blue-800/60 px-3 py-2"
        onPress={onPress}
      >
        <Text className="flex-1">{title}</Text>
        {name && <Text className="max-w-[60%] font-bold">{name}</Text>}
        <MaterialIcons name={name || onClear ? 'chevron-right' : 'add'} color="#65E2FF" size={20} />
      </Pressable>
      {onClear && (
        <Pressable
          accessibilityRole="button"
          className="h-[44px] w-[44px] items-center justify-center"
          accessibilityLabel={'Remove ' + title}
          onPress={onClear}
        >
          <MaterialIcons name="cancel" color="#91acb2" size={21} />
        </Pressable>
      )}
    </View>
  );
}
