import { useState } from 'react';
import { View } from 'react-native';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { RelistenButton } from '@/relisten/components/relisten_button';
import type { SongId } from '@/relisten/api/catalog/resources';
import type { SongRule } from '@/relisten/api/catalog/show_finder';
import type { Choice } from './picker';
import { Group, Options, Field, PickField, Sheet } from './form';
import { bounds, minutes, numberText, setName, validBounds } from './query';

function RangeFields({
  unit,
  min,
  max,
  changeMin,
  changeMax,
}: {
  unit: 'minutes' | 'appearances';
  min: string;
  max: string;
  changeMin: (v: string) => void;
  changeMax: (v: string) => void;
}) {
  const keyboardType = unit === 'minutes' ? 'decimal-pad' : 'number-pad';
  return (
    <View style={{ gap: 12 }} className="flex-row">
      {(['Min', 'Max'] as const).map((label) => (
        <View
          key={label}
          className="flex-1 flex-row items-center rounded-lg border border-white/20 bg-relisten-blue-950/40 pl-3"
        >
          <Text className="text-sm text-gray-300">{label}</Text>
          <Field
            label={label + ' ' + unit}
            className="flex-1 px-2 text-base text-white"
            keyboardType={keyboardType}
            placeholder="Any"
            value={label === 'Min' ? min : max}
            onChangeText={label === 'Min' ? changeMin : changeMax}
          />
        </View>
      ))}
    </View>
  );
}

export function SongEditor({
  rule,
  songs,
  close,
  apply,
}: {
  rule: SongRule;
  songs: Choice<SongId>[];
  close: () => void;
  apply: (rule?: SongRule) => void;
}) {
  const [draft, setDraft] = useState(rule);
  const sets = ['Any', '1', '2', '3', 'Encore', 'Other'];
  const original = setName(rule).replace('Set ', '') || 'Any';
  const [set, chooseSet] = useState(sets.includes(original) ? original : 'Other');
  const [number, changeNumber] = useState(sets.includes(original) ? '' : original);
  const [minPlays, setMinPlays] = useState(numberText(rule.occurrences?.min));
  const [maxPlays, setMaxPlays] = useState(numberText(rule.occurrences?.max));
  const [total, setTotal] = useState(rule.duration?.measure === 'total');
  const [min, setMin] = useState(
    numberText(
      rule.duration?.min_seconds === undefined ? undefined : rule.duration.min_seconds / 60
    )
  );
  const [max, setMax] = useState(
    numberText(
      rule.duration?.max_seconds === undefined ? undefined : rule.duration.max_seconds / 60
    )
  );
  const counts = bounds(minPlays, maxPlays);
  const low = minutes(min),
    high = minutes(max);
  const chosenNumber = set === 'Other' ? Number(number) : Number(set);
  const error =
    set !== 'Any' && set !== 'Encore' && !validBounds({ min: chosenNumber })
      ? 'Enter a set number starting at 1.'
      : !validBounds(counts)
        ? 'Use whole numbers from 1, with minimum first.'
        : !validBounds({ min: low, max: high }, 0)
          ? 'Check the length range. Enter the shorter time first.'
          : [draft.song_id, draft.segued_from, draft.segued_into].some(
                (id) => id && !songs.some((s) => s.id === id)
              )
            ? 'Replace the unavailable song.'
            : undefined;
  function save() {
    apply({
      ...draft,
      set:
        set === 'Any' ? undefined : set === 'Encore' ? { encore: true } : { number: chosenNumber },
      occurrences: counts,
      duration:
        min || max
          ? { measure: total ? 'total' : 'longest', min_seconds: low, max_seconds: high }
          : undefined,
    });
  }
  const positions = ['Anywhere', 'Opener', 'Closer'];
  return (
    <Sheet title="Song filters" onClose={close} apply={save} error={error}>
      <PickField
        title="Song"
        choices={songs}
        id={draft.song_id}
        canClear={false}
        onChange={(c) => c && setDraft({ ...draft, song_id: c.id })}
      />
      <Group title="Set">
        <Options labels={sets} value={set} change={chooseSet} />
        {set === 'Other' && (
          <Field
            label="Set number"
            keyboardType="number-pad"
            value={number}
            onChangeText={changeNumber}
          />
        )}
      </Group>
      <Group
        title="Length in minutes"
        hint={
          total
            ? 'Add every appearance in the selected set or show, then take the median across recordings.'
            : 'Take the longest appearance on each recording, then use the median across recordings.'
        }
      >
        <Options
          labels={['Longest', 'Total']}
          value={total ? 'Total' : 'Longest'}
          change={(v) => setTotal(v === 'Total')}
        />
        <RangeFields unit="minutes" min={min} max={max} changeMin={setMin} changeMax={setMax} />
      </Group>
      <Group title="Times played">
        <RangeFields
          unit="appearances"
          min={minPlays}
          max={maxPlays}
          changeMin={setMinPlays}
          changeMax={setMaxPlays}
        />
      </Group>
      <Group title="Position in set">
        <Options
          labels={positions}
          value={
            draft.position === 'opener'
              ? 'Opener'
              : draft.position === 'closer'
                ? 'Closer'
                : 'Anywhere'
          }
          change={(v) =>
            setDraft({
              ...draft,
              position: v === 'Opener' ? 'opener' : v === 'Closer' ? 'closer' : undefined,
            })
          }
        />
      </Group>
      <Group title="Segues">
        <PickField
          title="Segued from"
          choices={songs}
          id={draft.segued_from}
          onChange={(c) => setDraft({ ...draft, segued_from: c?.id })}
        />
        <PickField
          title="Segued into"
          choices={songs}
          id={draft.segued_into}
          onChange={(c) => setDraft({ ...draft, segued_into: c?.id })}
        />
      </Group>
      <RelistenButton intent="outline" onPress={() => apply()}>
        Remove song
      </RelistenButton>
    </Sheet>
  );
}
