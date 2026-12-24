import { useMemo, useState } from 'react';
import { View, Switch, Pressable } from 'react-native';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { FilterChip } from '@/relisten/components/filtering/filter_chip';
import { encodeUuidCatalogId, retainShortCatalogId } from '@/relisten/api/catalog/identity';
import type { FinderPage, FinderQuery } from '@/relisten/api/catalog/show_finder';
import type { SongId } from '@/relisten/api/catalog/resources';
import type { Artist } from '@/relisten/realm/models/artist';
import { useVenues } from '@/relisten/realm/models/venue_repo';
import { useTours } from '@/relisten/realm/models/tour_repo';
import { Field, Group, Sheet, PickField } from './form';
import type { Choice } from './picker';
import { Years } from './years';
import { bounds, minutes, numberText, validBounds } from './query';

function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      className="min-h-[44px] flex-row items-center justify-between"
    >
      <Text className="flex-1 font-semibold">{label}</Text>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Switch value={value} trackColor={{ true: '#009DC1' }} />
      </View>
    </Pressable>
  );
}

function validDate(day?: string) {
  if (!day) return true;
  const ms = Date.parse(day);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day;
}
export function Filters({
  artist,
  query,
  bins,
  songs,
  labels,
  close,
  apply,
  discovery,
}: {
  artist: Artist;
  query: FinderQuery;
  bins: FinderPage['years'];
  songs: Choice<SongId>[];
  labels: Record<string, string>;
  close: () => void;
  apply: (q: FinderQuery, names: Record<string, string>) => void;
  discovery: boolean;
}) {
  const [draft, setDraft] = useState(query);
  const [from, setFrom] = useState(numberText(query.years?.min));
  const [to, setTo] = useState(numberText(query.years?.max));
  const [month, setMonth] = useState(numberText(query.month));
  const [jams, setJams] = useState(!!query.long_jams);
  const [count, setCount] = useState(String(query.long_jams?.min_songs ?? 2));
  const [length, setLength] = useState(String((query.long_jams?.min_seconds ?? 1200) / 60));
  const excluded = draft.exclude_song_ids ?? [];
  const venues = useVenues(artist.uuid);
  const tours = useTours(artist.uuid);
  const places = useMemo(
    () =>
      venues.data.map((v) => ({
        name: v.name || 'Unknown venue',
        id: retainShortCatalogId(v.uuid, 'venue'),
        detail: v.location ?? '',
        keywords: v.location + ' ' + v.aliases,
      })),
    [venues.data]
  );
  const runs = useMemo(
    () =>
      Array.from(tours.data, (t) => ({
        name: t.name,
        id: encodeUuidCatalogId(t.uuid, 'tour'),
      })),
    [tours.data]
  );
  const years = bounds(from, to);
  const minSeconds = minutes(length) ?? 0;
  const error =
    !validBounds(years) || [from, to].some((v) => v && v.length !== 4)
      ? 'Enter four-digit years, earliest first.'
      : !validDate(draft.date_from) ||
          !validDate(draft.date_to) ||
          (draft.date_from && draft.date_to && draft.date_from > draft.date_to)
        ? 'Use YYYY-MM-DD, earliest date first.'
        : month && (!validBounds({ min: Number(month) }) || Number(month) > 12)
          ? 'Choose a month from 1 to 12.'
          : jams && (!validBounds({ min: Number(count) }) || !validBounds({ min: minSeconds }))
            ? 'Enter a positive number of songs and minutes.'
            : undefined;
  function save() {
    const names: Record<string, string> = {};
    for (const c of [...places, ...runs])
      if (c.id === draft.venue_id || c.id === draft.tour_id) names[c.id] = c.name;
    apply(
      {
        ...draft,
        years,
        month: month ? Number(month) : undefined,
        long_jams: jams ? { min_songs: Number(count), min_seconds: minSeconds } : undefined,
        sort: !jams && draft.sort?.by === 'jam_count' ? undefined : draft.sort,
        exclude_song_ids: excluded.length ? excluded : undefined,
      },
      names
    );
  }
  return (
    <Sheet title="Show filters" apply={save} error={error} onClose={close}>
      <Years bins={bins} from={from} to={to} setFrom={setFrom} setTo={setTo} />
      {discovery && (
        <View className="rounded-xl bg-relisten-blue-800/40 p-4">
          <Toggle label="Long jams" value={jams} onChange={setJams} />
          {jams && (
            <>
              <View style={{ gap: 12 }} className="mt-2 flex-row">
                <View style={{ gap: 4 }} className="flex-1">
                  <Text>Min songs</Text>
                  <Field
                    label="Songs"
                    value={count}
                    keyboardType="number-pad"
                    onChangeText={setCount}
                  />
                </View>
                <View style={{ gap: 4 }} className="flex-1">
                  <Text>Minutes each</Text>
                  <Field
                    label="Minutes each"
                    value={length}
                    keyboardType="decimal-pad"
                    onChangeText={setLength}
                  />
                </View>
              </View>
              <Text className="mt-3 text-sm text-gray-300">
                Each song counts once, using its longest appearance. All song filters still apply.
              </Text>
            </>
          )}
        </View>
      )}
      <Toggle
        label="Soundboard only"
        value={!!draft.soundboard_only}
        onChange={(v) => setDraft({ ...draft, soundboard_only: v || undefined })}
      />
      <Group title="Exclude anywhere in the show">
        {excluded.length > 0 && (
          <View style={{ rowGap: 12 }} className="flex-row flex-wrap">
            {excluded.map((id) => (
              <FilterChip
                key={id}
                selected
                onPress={() =>
                  setDraft({ ...draft, exclude_song_ids: excluded.filter((x) => x !== id) })
                }
              >
                {labels[id] ?? 'Unavailable song'} {'\u00d7'}
              </FilterChip>
            ))}
          </View>
        )}
        {excluded.length < 16 && (
          <PickField
            title="Exclude a song"
            choices={songs.filter((s) => !excluded.includes(s.id))}
            onChange={(c) => c && setDraft({ ...draft, exclude_song_ids: [...excluded, c.id] })}
          />
        )}
      </Group>
      <Group title="Venue and location">
        <PickField
          title="Venue"
          choices={places}
          loading={venues.isNetworkLoading}
          id={draft.venue_id}
          onChange={(c) => setDraft({ ...draft, venue_id: c?.id })}
        />
        {(['city', 'region', 'country'] as const).map((k) => (
          <Field
            key={k}
            label={k[0].toUpperCase() + k.slice(1)}
            value={draft[k] ?? ''}
            onChangeText={(v) => setDraft({ ...draft, [k]: v || undefined })}
          />
        ))}
      </Group>
      <Group title="Dates" hint="Use YYYY-MM-DD for exact dates. All date filters apply together.">
        <View style={{ gap: 8 }} className="flex-row">
          {(['date_from', 'date_to'] as const).map((k, i) => (
            <Field
              key={k}
              label={i ? 'End date' : 'Start date'}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
              value={draft[k] ?? ''}
              onChangeText={(v) => setDraft({ ...draft, [k]: v || undefined })}
            />
          ))}
        </View>
        <Field
          label="Month (1 to 12)"
          value={month}
          keyboardType="number-pad"
          onChangeText={setMonth}
          maxLength={2}
        />
        {artist.features().tours && (
          <PickField
            title="Tour"
            choices={runs}
            loading={tours.isNetworkLoading}
            id={draft.tour_id}
            onChange={(c) => setDraft({ ...draft, tour_id: c?.id })}
          />
        )}
      </Group>
      <RelistenButton
        intent="outline"
        onPress={() =>
          apply(
            {
              songs: query.songs,
              q: query.q,
              sort: query.sort?.by === 'jam_count' ? undefined : query.sort,
              seed: query.seed,
            },
            {}
          )
        }
      >
        Clear show filters
      </RelistenButton>
    </Sheet>
  );
}
