import { Sheet } from './sheet';
import { useMemo, useState } from 'react';
import { View, Switch, Pressable } from 'react-native';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { FilterChip } from '@/relisten/components/filtering/filter_chip';
import { retainShortCatalogId } from '@/relisten/api/catalog/identity';
import type { FinderQuery } from '@/relisten/api/catalog/show_finder';
import type { SongId } from '@/relisten/api/catalog/resources';
import type { Artist } from '@/relisten/realm/models/artist';
import { useVenues } from '@/relisten/realm/models/venue_repo';
import { songActions, SongSheet, type SongAction } from './song_sheet';
import { Field, Group, PickButton } from './form';
import { ChoicePicker, type Choice, type ChoiceList } from './picker';
import { useYearPreview, type YearPreview } from './use_year_preview';
import { Years } from './years';
import {
  bounds,
  exclusionFilters,
  ruleLabel,
  updateRule,
  DEFAULT_LONG_JAMS,
  minuteText,
  minutes,
  numberText,
  validBounds,
  withJams,
} from './query';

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

export function Filters({
  artist,
  query,
  appliedPreview,
  songs,
  labels,
  close,
  apply,
}: {
  artist: Artist;
  query: FinderQuery;
  appliedPreview: YearPreview;
  songs: ChoiceList<SongId>;
  labels: Record<string, string>;
  close: () => void;
  apply: (q: FinderQuery, names: Record<string, string>) => void;
}) {
  const [draft, setDraft] = useState(query);
  const [from, setFrom] = useState(numberText(query.years?.min));
  const [to, setTo] = useState(numberText(query.years?.max));
  const [jams, setJams] = useState(!!query.long_jams);
  const jamDefaults = query.long_jams ?? DEFAULT_LONG_JAMS;
  const [count, setCount] = useState(String(jamDefaults.min_songs));
  const [length, setLength] = useState(String(minuteText(jamDefaults.min_seconds)));
  const excluded = exclusionFilters(draft, labels);
  const [picker, setPicker] = useState<'venue' | SongAction>();
  const [venue, setVenue] = useState<Choice<NonNullable<FinderQuery['venue_id']>>>();
  const included = draft.songs ?? [];
  const years = bounds(from, to);
  const minSeconds = minutes(length) ?? 0;
  const invalidJams =
    jams && (!validBounds({ min: Number(count) }) || !validBounds({ min: minSeconds }));
  const error =
    !validBounds(years) || [from, to].some((v) => v && v.length !== 4)
      ? 'Enter four-digit years, earliest first.'
      : invalidJams
        ? 'Enter a positive number of songs and minutes.'
        : undefined;
  const updated = useMemo(
    () => withJams(draft, jams ? { min_songs: Number(count), min_seconds: minSeconds } : undefined),
    [draft, jams, count, minSeconds]
  );
  const preview = useYearPreview(
    artist.uuid,
    query,
    appliedPreview,
    invalidJams ? undefined : updated
  );
  function save() {
    apply({ ...updated, years }, venue ? { [venue.id]: venue.name } : {});
  }
  function reset() {
    const sort = query.sort?.key ? undefined : withJams(query).sort;
    setDraft({ q: query.q, sort, seed: query.seed });
    setVenue(undefined);
    setFrom('');
    setTo('');
    setJams(false);
    setCount(String(DEFAULT_LONG_JAMS.min_songs));
    setLength(String(minuteText(DEFAULT_LONG_JAMS.min_seconds)));
  }
  const closePicker = () => setPicker(undefined);
  return (
    <Sheet title="Show filters" apply={save} error={error} onClose={close}>
      <Group title="Songs">
        {included.map((rule) => (
          <PickButton
            key={rule.key}
            title={ruleLabel(rule, labels, true)}
            onPress={() => setPicker(rule)}
            onClear={() => setDraft(updateRule(draft, rule.key))}
          />
        ))}
        {excluded.length > 0 && (
          <View style={{ rowGap: 12 }} className="flex-row flex-wrap">
            {excluded.map(({ key, label, remove }) => (
              <FilterChip
                key={key}
                selected
                icon="close"
                accessibilityLabel={'Remove filter ' + label}
                onPress={() => setDraft(remove())}
              >
                {label}
              </FilterChip>
            ))}
          </View>
        )}
        <View style={{ gap: 12 }} className="flex-row">
          {songActions(draft).map(({ action, label }) => (
            <View className="flex-1" key={action}>
              <PickButton title={label} onPress={() => setPicker(action)} />
            </View>
          ))}
        </View>
      </Group>
      <View className="rounded-xl bg-relisten-blue-800/60 px-3 pt-1">
        <Toggle
          label="Soundboard only"
          value={!!draft.soundboard_only}
          onChange={(v) => setDraft({ ...draft, soundboard_only: v || undefined })}
        />
        <View className="border-t border-white/10" />
        <Toggle label="Long jams" value={jams} onChange={setJams} />
        {jams && (
          <View style={{ gap: 12 }} className="flex-row py-2">
            <Field
              label="Min songs"
              value={count}
              keyboardType="number-pad"
              onChangeText={setCount}
            />
            <Field
              label="Minutes each"
              value={length}
              keyboardType="decimal-pad"
              onChangeText={setLength}
            />
          </View>
        )}
        <Text className="pb-3 text-sm text-gray-300">
          {jams
            ? 'Any song can count. Repeats count once.'
            : 'For example, any two songs lasting 20 minutes or more.'}
        </Text>
      </View>
      <Years
        artistUuid={artist.uuid}
        preview={preview}
        from={from}
        to={to}
        setFrom={setFrom}
        setTo={setTo}
      />
      <Group title="Venue and location">
        <PickButton
          title="Venue"
          name={draft.venue_id && (venue?.name ?? labels[draft.venue_id] ?? 'Unavailable')}
          onPress={() => setPicker('venue')}
          onClear={draft.venue_id ? () => setDraft({ ...draft, venue_id: undefined }) : undefined}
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
      <RelistenButton intent="outline" onPress={reset}>
        Clear all filters
      </RelistenButton>
      {picker === 'venue' && (
        <VenuePicker
          artist={artist}
          onClose={closePicker}
          onPick={(choice) => {
            setVenue(choice);
            setDraft({ ...draft, venue_id: choice.id });
            closePicker();
          }}
        />
      )}
      {picker && picker !== 'venue' && (
        <SongSheet
          action={picker}
          songs={songs}
          query={draft}
          close={closePicker}
          apply={(next) => {
            setDraft(next);
            closePicker();
          }}
        />
      )}
    </Sheet>
  );
}

function VenuePicker({
  artist,
  ...props
}: {
  artist: Artist;
  onClose: () => void;
  onPick: (choice: Choice<NonNullable<FinderQuery['venue_id']>>) => void;
}) {
  const venues = useVenues(artist.uuid);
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
  return <ChoicePicker title="Venue" choices={{ ...venues, data: places }} {...props} />;
}
