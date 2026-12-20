import type { PropsWithChildren } from 'react';
import { View } from 'react-native';
import { FilterStrip } from '@/relisten/components/filtering/filter_bar';
import { FilterChip } from '@/relisten/components/filtering/filter_chip';
import { RelistenText } from '@/relisten/components/relisten_text';
import { LITERAL_READING_ID, visibleChips, visibleReadings } from '../search_presentation';
import type { SearchSession, SearchSessionState } from '../search_session';
import { showsTabChip, tabCountLabel } from '../search_tab_counts';
import type { SearchScope } from '../search_types';

const SCOPE_LABELS: { scope: SearchScope; label: string }[] = [
  { scope: 'artists', label: 'Artists' },
  { scope: 'songs', label: 'Songs' },
  { scope: 'venues', label: 'Venues' },
  { scope: 'shows', label: 'Shows' },
  { scope: 'sources', label: 'Sources' },
  { scope: 'playlists', label: 'Playlists' },
  { scope: 'reviews', label: 'Reviews' },
];

function ChipRow({ children }: PropsWithChildren) {
  return (
    <View className="min-h-[48px] flex-row items-center bg-relisten-blue-800">
      <FilterStrip>{children}</FilterStrip>
    </View>
  );
}

export function SearchChipsHeader({
  online,
  session,
  state,
  includePlaylists,
  narrowingLabel,
  onClearNarrowing,
}: {
  online: boolean;
  session: SearchSession;
  state: SearchSessionState;
  includePlaylists: boolean;
  narrowingLabel?: string;
  onClearNarrowing: () => void;
}) {
  const { query, scope, deviceOnly, artistFilter } = state.inputs;
  const counts = state.tabTotals?.counts;
  const moreScopes = state.response?.more_scopes ?? [];
  const chips = online
    ? visibleChips(state)
    : artistFilter
      ? [{ key: 'artist', ...artistFilter }]
      : [];
  const readings = online ? visibleReadings(state) : [];
  const select = (next: SearchScope | 'device') => {
    onClearNarrowing();
    session.setScope(next);
  };

  return (
    <>
      {online && query.trim() !== '' && (
        <ChipRow>
          <FilterChip selected={!deviceOnly && scope === 'all'} onPress={() => select('all')}>
            All
          </FilterChip>
          <FilterChip selected={deviceOnly} onPress={() => select('device')}>
            On this device
          </FilterChip>
          {SCOPE_LABELS.map((entry) => {
            if (entry.scope === 'playlists' && !includePlaylists) return null;
            if (!showsTabChip(entry.scope, { selected: scope, counts, moreScopes })) return null;
            const count = counts?.[entry.scope];
            return (
              <FilterChip
                key={entry.scope}
                selected={!deviceOnly && entry.scope === scope}
                onPress={() => select(entry.scope)}
              >
                {entry.label}
                {count && count.count > 0 && (
                  <RelistenText className="font-normal text-gray-300">{` ${tabCountLabel(count)}`}</RelistenText>
                )}
              </FilterChip>
            );
          })}
        </ChipRow>
      )}
      {(chips.length > 0 || narrowingLabel) && (
        <ChipRow>
          {chips.map((chip) => (
            <FilterChip
              key={`${chip.key}:${chip.label}`}
              accessibilityLabel={`Remove ${chip.label}`}
              onPress={() => {
                onClearNarrowing();
                session.removeChip(chip.key);
              }}
            >
              {chip.label} ×
            </FilterChip>
          ))}
          {narrowingLabel && (
            <FilterChip accessibilityLabel={`Remove ${narrowingLabel}`} onPress={onClearNarrowing}>
              {narrowingLabel} ×
            </FilterChip>
          )}
        </ChipRow>
      )}
      {readings.some((reading) => reading.chips.length > 0) && (
        <ChipRow>
          {readings.map((reading) => {
            const selected = state.response?.readings.applied?.id === reading.id;
            const label =
              reading.id === LITERAL_READING_ID
                ? `Exactly “${(state.responseInputs?.query ?? query).trim()}”`
                : reading.chips.map((chip) => chip.label).join(', ');
            return (
              <FilterChip
                key={reading.id}
                selected={selected}
                onPress={() => session.selectReading(selected ? null : reading.id)}
              >
                {label}
              </FilterChip>
            );
          })}
        </ChipRow>
      )}
    </>
  );
}
