import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FilterStrip } from '@/relisten/components/filtering/filter_bar';
import { FilterChip } from '@/relisten/components/filtering/filter_chip';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { RelistenBlue } from '@/relisten/relisten_blue';
import type { FinderQuery } from '@/relisten/api/catalog/show_finder';
import { type MatchedFile, matchingIds } from './files';
import { Sheet } from './form';
import { ruleLabel } from './query';
import type { FinderRow } from './use_results';

export interface Selection {
  checked: Set<string>;
  toggle: (files: MatchedFile[]) => void;
}
export function Check({ checked }: { checked: boolean }) {
  return (
    <Ionicons
      name={checked ? 'checkmark-circle' : 'ellipse-outline'}
      size={24}
      color={checked ? RelistenBlue[400] : 'rgba(255,255,255,0.5)'}
    />
  );
}

export function SelectionControls({
  rows,
  query,
  labels,
  apply,
}: {
  rows: FinderRow[];
  query: FinderQuery;
  labels: Record<string, string>;
  apply: (ids: Set<string>) => void;
}) {
  const [bySong, pick] = useState(false);
  const choices = useMemo(() => {
    const options = new Map<string, string>();
    for (const rule of query.songs ?? []) options.set(rule.key, ruleLabel(rule, labels));
    for (const { item } of rows) {
      for (const { name, key, occurrences } of item.matched_songs) {
        if (occurrences.length && !options.has(key)) options.set(key, name + ' (long jam)');
      }
    }
    return Array.from(options);
  }, [rows, query, labels]);
  return (
    <View className="flex-row bg-relisten-blue-800 py-1">
      <FilterStrip>
        <FilterChip onPress={() => apply(new Set())}>Clear</FilterChip>
        <FilterChip onPress={() => apply(matchingIds(rows))}>Matches</FilterChip>
        {choices.length > 1 && <FilterChip onPress={() => pick(true)}>Select by song</FilterChip>}
        <FilterChip
          accessibilityLabel="Select the longest appearance of each song per show"
          onPress={() => apply(matchingIds(rows, 'longest'))}
        >
          Longest
        </FilterChip>
      </FilterStrip>
      {bySong && (
        <PickSongs
          choices={choices}
          close={() => pick(false)}
          apply={(keys) => {
            pick(false);
            apply(matchingIds(rows, keys));
          }}
        />
      )}
    </View>
  );
}

function PickSongs({
  choices,
  close,
  apply,
}: {
  choices: [string, string][];
  close: () => void;
  apply: (keys: Set<string>) => void;
}) {
  const [keys, setKeys] = useState(new Set<string>());
  return (
    <Sheet title="Select by song" onClose={close} apply={keys.size ? () => apply(keys) : undefined}>
      <Text>Replace your selection with matches for these songs in the loaded shows.</Text>
      {choices.map(([key, name]) => (
        <Pressable
          accessibilityLabel={name}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: keys.has(key) }}
          key={key}
          className="flex-row items-center min-h-[44px]"
          onPress={() => {
            const next = new Set(keys);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            setKeys(next);
          }}
        >
          <Text className="flex-1 pr-2 font-semibold">{name}</Text>
          <Check checked={keys.has(key)} />
        </Pressable>
      ))}
    </Sheet>
  );
}
