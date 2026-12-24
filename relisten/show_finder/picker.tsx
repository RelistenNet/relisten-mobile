import type { NetworkBackedResults } from '@/relisten/realm/network_backed_results';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { useRef, useState } from 'react';
import { FlatList, Pressable, View, TextInput, type TextInputInstance } from 'react-native';
import { FinderSheet } from './sheet';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { MaterialIcons } from '@expo/vector-icons';
import { RelistenBlue } from '@/relisten/relisten_blue';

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
    <FinderSheet title={title} onClose={onClose} onShow={() => input.current?.focus()}>
      <FlatList
        stickyHeaderIndices={[0]}
        ListHeaderComponent={
          <View className="bg-relisten-blue-900">
            <View className="mx-4 my-3 flex-row items-center rounded-xl bg-white/10 px-3">
              <MaterialIcons name="search" size={21} color="#91acb2" />
              <TextInput
                ref={input}
                accessibilityLabel={'Search ' + title}
                placeholder="Search"
                placeholderTextColor="#91acb2"
                clearButtonMode="while-editing"
                autoCorrect={false}
                autoCapitalize="none"
                value={text}
                onChangeText={setText}
                className="min-h-[44px] flex-1 pl-2 text-base text-white"
              />
            </View>
          </View>
        }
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
            accessibilityLabel={[item.name, item.detail].filter(Boolean).join(', ')}
          >
            {({ pressed }) => (
              <View
                className="flex-row items-center border-b border-white/10 px-4 py-2"
                style={{
                  minHeight: 48,
                  gap: 12,
                  backgroundColor: pressed ? RelistenBlue[800] : RelistenBlue[900],
                }}
              >
                <Text className="flex-1 font-semibold">{item.name}</Text>
                <Text className="max-w-[48%] text-right text-sm text-gray-300">{item.detail}</Text>
              </View>
            )}
          </Pressable>
        )}
      />
    </FinderSheet>
  );
}
