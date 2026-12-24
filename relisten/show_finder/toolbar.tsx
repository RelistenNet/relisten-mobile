import { useEffect, useState } from 'react';
import { MaterialIcons } from '@expo/vector-icons';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { View, Pressable } from 'react-native';
import { ControlledFilterBar, FilterStrip } from '@/relisten/components/filtering/filter_bar';
import { FilterChip } from '@/relisten/components/filtering/filter_chip';
import type { Artist } from '@/relisten/realm/models/artist';
import type { FinderPage, FinderQuery, SongRule } from '@/relisten/api/catalog/show_finder';
import type { SongId } from '@/relisten/api/catalog/resources';
import { ChoicePicker, type Choice } from './picker';
import { Filters } from './filters';
import { SongEditor } from './song_editor';
import { FinderSortMenu } from './sort';
import { jamLabel, rangeLabel, ruleLabel, updateRule } from './query';
import { finderRollout } from './rollout';

export function Toolbar({
  artist,
  query,
  apply,
  history,
  bins,
  songs,
  loading,
  labels,
}: {
  artist: Artist;
  query: FinderQuery;
  history: () => void;
  apply: (q: FinderQuery, names?: Record<string, string>) => void;
  bins: FinderPage['years'];
  songs: Choice<SongId>[];
  loading: boolean;
  labels: Record<string, string>;
}) {
  const [editor, edit] = useState<'add' | 'filters' | SongRule>();
  const [text, setText] = useState(query.q ?? '');
  const discovery = finderRollout(artist).discovery;
  const rules = query.songs ?? [];
  const extra = [
    query.month,
    query.date_from,
    query.date_to,
    query.venue_id,
    query.tour_id,
    query.city,
    query.region,
    query.country,
    query.exclude_song_ids?.length,
    query.soundboard_only,
  ].filter(Boolean).length;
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
        {rules.length < 8 && <FilterChip onPress={() => edit('add')}>+ Song</FilterChip>}
        <FilterChip selected={!!(extra || query.years)} onPress={() => edit('filters')}>
          {query.years ? rangeLabel(query.years.min, query.years.max) : 'Filters'}
          {extra ? ' · ' + extra : ''}
        </FilterChip>
        {discovery && (
          <FilterChip
            selected={!!query.long_jams}
            onPress={() =>
              query.long_jams
                ? edit('filters')
                : submit({ ...query, long_jams: { min_songs: 2, min_seconds: 1200 } })
            }
          >
            {query.long_jams ? jamLabel(query.long_jams) : 'Long jams'}
          </FilterChip>
        )}
        {query.soundboard_only && (
          <FilterChip selected onPress={() => submit({ ...query, soundboard_only: undefined })}>
            SBD &times;
          </FilterChip>
        )}
      </ControlledFilterBar>
      {rules.length > 0 && (
        <View className="flex-row pb-2">
          <FilterStrip>
            {rules.map((rule) => (
              <FilterChip
                key={rule.key}
                selected
                onPress={() => edit(rule)}
                accessibilityLabel={'Edit ' + ruleLabel(rule, labels)}
              >
                {ruleLabel(rule, labels)} {'\u2304'}
              </FilterChip>
            ))}
          </FilterStrip>
        </View>
      )}
      <View className="border-t border-white/10">
        <View className="flex-row">
          <FilterStrip>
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
          </FilterStrip>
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
      {editor === 'add' && (
        <ChoicePicker
          title="Find a song"
          choices={songs}
          loading={loading}
          onClose={() => edit(undefined)}
          onPick={(choice) => {
            const rule = { key: String(Date.now()), song_id: choice.id };
            submit(updateRule(query, rule.key, rule));
          }}
        />
      )}
      {editor === 'filters' && (
        <Filters
          artist={artist}
          query={query}
          bins={bins}
          songs={songs}
          labels={labels}
          discovery={discovery}
          close={() => edit(undefined)}
          apply={submit}
        />
      )}
      {typeof editor === 'object' && (
        <SongEditor
          rule={editor}
          songs={songs}
          close={() => edit(undefined)}
          apply={(rule) => submit(updateRule(query, editor.key, rule))}
        />
      )}
    </View>
  );
}
