import { useState } from 'react';
import { Platform, Pressable, View, useWindowDimensions } from 'react-native';
import DateTimePicker from '@expo/ui/community/datetime-picker';
import { MaterialIcons } from '@expo/vector-icons';
import dayjs from 'dayjs';
import { NativeMenuView } from '@/relisten/components/menus/native_menu_view';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { getShowDate } from '@/relisten/util/date';
import type { FinderQuery, Bounds } from '@/relisten/api/catalog/show_finder';
import { Group } from './form';
import { FinderSheet } from './sheet';
import { monthName } from './query';

const months = ['Any month', ...Array.from({ length: 12 }, (_, i) => monthName(i + 1))];
const edges = ['date_from', 'date_to'] as const;
type Edge = (typeof edges)[number];
const titles = { date_from: 'Start date', date_to: 'End date' };

function DayPicker({
  edge,
  draft,
  years,
  close,
  pick,
}: {
  edge: Edge;
  draft: FinderQuery;
  years?: Bounds;
  close: () => void;
  pick: (date: string) => void;
}) {
  const { height } = useWindowDimensions();
  const start = edge === 'date_from';
  const other = start ? draft.date_to : draft.date_from;
  const [day, setDay] = useState(() => {
    // Parse date-only strings locally so a time zone offset cannot change the show day.
    if (draft[edge] || other) return dayjs(draft[edge] ?? other).toDate();
    const year = start ? years?.min : years?.max;
    if (!year || year < 1000 || year > 9999) return new Date();
    return start ? new Date(year, 0, 1) : new Date(year, 11, 31);
  });
  const ios = Platform.OS === 'ios';
  const picker = (
    <DateTimePicker
      value={day}
      minimumDate={!start && other ? dayjs(other).toDate() : undefined}
      maximumDate={start && other ? dayjs(other).toDate() : undefined}
      style={ios ? { alignSelf: 'center', width: 320, maxWidth: '100%' } : undefined}
      themeVariant="dark"
      display={ios ? 'spinner' : 'default'}
      onDismiss={close}
      onValueChange={(_, date) => (ios ? setDay(date) : pick(getShowDate(date)))}
    />
  );
  if (!ios) return picker;
  return (
    <FinderSheet
      title={titles[edge]}
      height={Math.min(1, 370 / height)}
      onClose={close}
      apply={() => pick(getShowDate(day))}
    >
      <View className="flex-1 justify-center pb-5">{picker}</View>
    </FinderSheet>
  );
}

export function Dates({
  draft,
  years,
  change,
}: {
  draft: FinderQuery;
  years?: Bounds;
  change: (query: FinderQuery) => void;
}) {
  const [open, setOpen] = useState<Edge>();
  const month = draft.month ?? 0;
  return (
    <Group title="Dates">
      <View className="rounded-xl bg-relisten-blue-800/60">
        {edges.map((edge) => (
          <View key={edge} className="ml-3 flex-row items-center border-b border-white/10">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={titles[edge]}
              accessibilityValue={{ text: draft[edge] ?? 'Any' }}
              className="min-h-[48px] flex-1 flex-row items-center"
              onPress={() => setOpen(edge)}
            >
              <Text className="flex-1">{titles[edge]}</Text>
              <Text className="font-semibold text-relisten-blue-200">
                {draft[edge] ? dayjs(draft[edge]).format('MMM D, YYYY') : 'Any'}
              </Text>
              {!draft[edge] && (
                <MaterialIcons
                  name="calendar-today"
                  size={18}
                  color={RelistenBlue[200]}
                  style={{ marginHorizontal: 13 }}
                />
              )}
            </Pressable>
            {draft[edge] && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={'Clear ' + titles[edge].toLowerCase()}
                className="h-[44px] w-[44px] items-center justify-center"
                onPress={() => change({ ...draft, [edge]: undefined })}
              >
                <MaterialIcons name="cancel" color="#91acb2" size={20} />
              </Pressable>
            )}
          </View>
        ))}
        <NativeMenuView
          accessibilityLabel={'Month, ' + months[month]}
          accessibilityRole="button"
          actions={months.map((title, index) => ({
            title,
            id: String(index),
            state: index === month ? 'on' : 'off',
          }))}
          onPressAction={({ nativeEvent }) =>
            change({ ...draft, month: Number(nativeEvent.event) || undefined })
          }
        >
          <View className="min-h-[48px] flex-row items-center pl-3">
            <Text className="flex-1">Month</Text>
            <Text className="font-semibold text-relisten-blue-200">{months[month]}</Text>
            <MaterialIcons
              name="unfold-more"
              color={RelistenBlue[200]}
              size={20}
              style={{ marginHorizontal: 12 }}
            />
          </View>
        </NativeMenuView>
      </View>
      {open && (
        <DayPicker
          edge={open}
          years={years}
          draft={draft}
          close={() => setOpen(undefined)}
          pick={(date) => {
            change({ ...draft, [open]: date });
            setOpen(undefined);
          }}
        />
      )}
    </Group>
  );
}
