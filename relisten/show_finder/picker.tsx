import type { NetworkBackedResults } from '@/relisten/realm/network_backed_results';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { useRef, useState } from 'react';
import { FlatList, Modal, Pressable, View, type TextInputInstance } from 'react-native';
import { SearchFilterBar } from '@/relisten/components/filtering/filter_bar';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { MaterialIcons } from '@expo/vector-icons';

export interface Choice<T extends string = string> {
  id: T;
  name: string;
  detail?: string;
  keywords?: string;
}
export type ChoiceList<T extends string> = NetworkBackedResults<Choice<T>[]>;

export function ChoicePicker<T extends string>({
  title,
  choices,
  onPick,
  onClose,
}: {
  title: string;
  choices: ChoiceList<T>;
  onPick: (option: Choice<T>) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const input = useRef<TextInputInstance>(null);
  const term = text.trim().toLowerCase();
  const rows = choices.data.filter(
    (row) => !term || (row.name + ' ' + (row.keywords ?? '')).toLowerCase().includes(term)
  );
  return (
    <Modal
      visible
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      animationType="slide"
      onShow={() => input.current?.focus()}
    >
      <View className="flex-1 bg-relisten-blue-900 pt-5">
        <Text className="px-4 text-2xl font-bold">{title}</Text>
        <View>
          <SearchFilterBar
            innerRef={input}
            search={setText}
            searchText={text}
            placeholder={title}
            exitSearch={onClose}
          />
        </View>
        <FlatList
          keyboardShouldPersistTaps="handled"
          keyExtractor={(row) => row.id}
          data={rows}
          keyboardDismissMode="on-drag"
          automaticallyAdjustKeyboardInsets
          ListEmptyComponent={
            choices.isNetworkLoading ? (
              <Text className="p-4">Loading...</Text>
            ) : choices.errors?.length ? (
              <View className="items-center gap-3 p-4">
                <Text>Could not load choices.</Text>
                <RelistenButton onPress={() => choices.refresh(true)}>Try again</RelistenButton>
              </View>
            ) : (
              <Text className="p-4">No matches</Text>
            )
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => onPick(item)}
              className="flex-row items-center gap-3 border-b border-white/10 px-4 py-4 active:bg-relisten-blue-800"
            >
              <Text className="flex-1 font-semibold">{item.name}</Text>
              <Text className="text-sm text-gray-300">{item.detail}</Text>
              <MaterialIcons name="add" color="#65E2FF" size={22} />
            </Pressable>
          )}
        />
      </View>
    </Modal>
  );
}
