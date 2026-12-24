import { type PropsWithChildren, useState } from 'react';
import { Modal, Pressable, ScrollView, TextInput, View, type TextInputProps } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { MaterialIcons } from '@expo/vector-icons';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { FilterChip } from '@/relisten/components/filtering/filter_chip';
import { ChoicePicker, type Choice } from './picker';

export function Sheet({
  title,
  onClose,
  apply,
  children,
  error,
}: PropsWithChildren<{ title: string; onClose: () => void; apply?: () => void; error?: string }>) {
  return (
    <Modal presentationStyle="pageSheet" animationType="slide" visible onRequestClose={onClose}>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#001D24' }}>
        <View style={{ gap: 12 }} className="flex-row items-center border-b border-white/10 p-4">
          <Pressable
            onPress={onClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <MaterialIcons name="close" color="white" size={25} />
          </Pressable>
          <Text className="flex-1 text-xl font-bold">{title}</Text>
          {apply && (
            <RelistenButton disabled={!!error} onPress={apply}>
              Apply
            </RelistenButton>
          )}
        </View>
        {error && (
          <Text accessibilityLiveRegion="polite" className="px-4 pt-3 text-orange-200">
            {error}
          </Text>
        )}
        <ScrollView
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ gap: 18, padding: 18, paddingBottom: 60 }}
        >
          {children}
        </ScrollView>
      </GestureHandlerRootView>
    </Modal>
  );
}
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
  prefix,
  ...props
}: TextInputProps & { label: string; prefix?: string }) {
  return (
    <View
      className="flex-1 flex-row items-center rounded-lg border border-white/20 bg-relisten-blue-950/40 px-3"
      style={{ gap: 10 }}
    >
      {prefix && <Text className="text-sm text-gray-300">{prefix}</Text>}
      <TextInput
        accessibilityLabel={label}
        autoCorrect={false}
        placeholder={label}
        placeholderTextColor="#91acb2"
        style={{ minHeight: 46 }}
        className="flex-1 py-3 text-base text-white"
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
  loading,
}: {
  title: string;
  choices: Choice<T>[];
  id?: T;
  onChange: (choice?: Choice<T>) => void;
  canClear?: boolean;
  loading?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const name = id ? (choices.find((c) => c.id === id)?.name ?? 'Choose a replacement') : undefined;
  return (
    <>
      <PickButton
        title={title}
        name={name}
        onPress={() => setOpen(true)}
        onClear={canClear ? () => onChange() : undefined}
      />
      {open && (
        <ChoicePicker
          title={title}
          choices={choices}
          loading={loading}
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
    <View style={{ gap: 12 }} className="flex-row items-center">
      <Pressable
        accessibilityRole="button"
        style={{ gap: 8 }}
        className="min-h-[44px] flex-1 flex-row items-center rounded-lg bg-relisten-blue-800/60 px-3 py-2"
        onPress={onPress}
      >
        <Text className="flex-1">{title}</Text>
        {name && <Text className="max-w-[60%] font-bold">{name}</Text>}
        <MaterialIcons name={name ? 'chevron-right' : 'add'} color="#65E2FF" size={20} />
      </Pressable>
      {onClear && name && (
        <Pressable
          accessibilityRole="button"
          hitSlop={10}
          accessibilityLabel={'Remove ' + title}
          onPress={onClear}
        >
          <MaterialIcons name="cancel" color="#91acb2" size={21} />
        </Pressable>
      )}
    </View>
  );
}
