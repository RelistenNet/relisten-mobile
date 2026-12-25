import { useEffect, useState } from 'react';
import { MaterialIcons } from '@expo/vector-icons';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { View, Pressable } from 'react-native';
import { ControlledFilterBar, FilterStrip } from '@/relisten/components/filtering/filter_bar';
import { FilterChip } from '@/relisten/components/filtering/filter_chip';
import type { Artist } from '@/relisten/realm/models/artist';
import type { FinderQuery } from '@/relisten/api/catalog/show_finder';
import type { SongId } from '@/relisten/api/catalog/resources';
import type { ChoiceList } from './picker';
import { songActions, SongSheet, type SongAction } from './song_sheet';
import type { YearPreview } from './use_year_preview';
import { Filters } from './filters';
import { FinderSortMenu } from './sort';
import { ruleLabel, showFilters } from './query';

export function Toolbar({
  artist,
  query,
  apply,
  history,
  appliedPreview,
  songs,
  labels,
}: {
  artist: Artist;
  query: FinderQuery;
  history: () => void;
  apply: (q: FinderQuery, names?: Record<string, string>) => void;
  appliedPreview: YearPreview;
  songs: ChoiceList<SongId>;
  labels: Record<string, string>;
}) {
  const [editor, edit] = useState<SongAction | 'filters'>();
  const [text, setText] = useState(query.q ?? '');
  const rules = query.songs ?? [];
  const filters = showFilters(query, labels);
  const hasFilters = rules.length + filters.length > 0;
  useEffect(() => {
    if (text.trim() === (query.q ?? '')) return;
    const timer = setTimeout(() => apply({ ...query, q: text.trim() || undefined }), 400);
    return () => clearTimeout(timer);
  }, [text, query, apply]);
  function submit(q: FinderQuery, names?: Record<string, string>) {
    edit(undefined);
    apply({ ...q, q: text.trim() || undefined }, names);
  }
  return (
    <View className="bg-relisten-blue-800">
      <ControlledFilterBar
        searchPlaceholder="Date, venue or location"
        searchText={text}
        initiallySearching={query.q ? 'restored' : false}
        onSearchTextChanged={(v) => setText(v?.slice(0, 128) ?? '')}
      >
        <FilterChip selected={hasFilters} onPress={() => edit('filters')}>
          Filters
        </FilterChip>
        {songActions(query).map(({ action, label }) => (
          <FilterChip key={action} onPress={() => edit(action)}>
            {label}
          </FilterChip>
        ))}
      </ControlledFilterBar>
      {hasFilters && (
        <View className="flex-row pb-2">
          <FilterStrip>
            {rules.map((rule) => (
              <FilterChip
                key={rule.key}
                selected
                onPress={() => edit(rule)}
                icon="edit"
                accessibilityLabel={'Edit ' + ruleLabel(rule, labels)}
              >
                {ruleLabel(rule, labels, true)}
              </FilterChip>
            ))}
            {filters.map(({ key, label, remove }) => (
              <FilterChip
                selected
                key={key}
                onPress={() => submit(remove())}
                icon="close"
                accessibilityLabel={'Remove ' + label}
              >
                {label}
              </FilterChip>
            ))}
          </FilterStrip>
        </View>
      )}
      <View className="border-t border-white/10">
        <View className="flex-row">
          <View className="flex-1 justify-center py-1 pl-4">
            <FinderSortMenu
              query={query}
              labels={labels}
              onChange={(sort) =>
                submit({
                  ...query,
                  sort,
                  seed: sort.by === 'random' ? String(Date.now()) : undefined,
                })
              }
            />
          </View>
          <Pressable
            className="flex-row items-center px-4"
            accessibilityRole="button"
            accessibilityLabel="Recent searches"
            onPress={history}
          >
            <MaterialIcons name="history" size={21} color="#65E2FF" />
            <Text className="pl-1 text-sm font-semibold">Recent</Text>
          </Pressable>
        </View>
      </View>
      {editor && editor !== 'filters' && (
        <SongSheet
          action={editor}
          songs={songs}
          query={query}
          close={() => edit(undefined)}
          apply={submit}
        />
      )}
      {editor === 'filters' && (
        <Filters
          artist={artist}
          query={query}
          appliedPreview={appliedPreview}
          songs={songs}
          labels={labels}
          close={() => edit(undefined)}
          apply={submit}
        />
      )}
    </View>
  );
}
