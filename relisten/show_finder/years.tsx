import { View, Pressable } from 'react-native';
import { RangeSlider } from '@/relisten/components/range_slider';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { useMemo } from 'react';
import { useYears } from '@/relisten/realm/models/year_repo';
import type { YearPreview } from './use_year_preview';
import { Field } from './form';

function YearField({
  label,
  value,
  change,
  base,
}: {
  label: string;
  value: string;
  change: (v: string) => void;
  base: number;
}) {
  return (
    <View className="min-w-[155px] flex-1 flex-row items-center">
      <Pressable
        className="h-12 w-9 justify-center"
        accessibilityLabel={'Decrease ' + label}
        accessibilityRole="button"
        onPress={() => change(String(base - 1))}
      >
        <Text className="text-center text-2xl">-</Text>
      </Pressable>
      <Field
        label={label}
        caption=""
        keyboardType="number-pad"
        textAlign="center"
        placeholder={String(base)}
        value={value}
        onChangeText={change}
        maxLength={4}
      />
      <Pressable
        className="h-12 w-9 justify-center"
        accessibilityLabel={'Increase ' + label}
        accessibilityRole="button"
        onPress={() => change(String(base + 1))}
      >
        <Text className="text-center text-2xl">+</Text>
      </Pressable>
    </View>
  );
}
export function Years({
  artistUuid,
  preview,
  from,
  to,
  setFrom,
  setTo,
}: {
  artistUuid: string;
  preview: YearPreview;
  from: string;
  to: string;
  setFrom: (v: string) => void;
  setTo: (v: string) => void;
}) {
  // Keep the slider independent of the current matches, even for an empty search.
  const years = useYears(artistUuid);
  const range = useMemo(() => {
    const values = years.data.map((y) => Number(y.year)).filter((y) => y >= 1000 && y <= 9999);
    return values.length ? { first: Math.min(...values), last: Math.max(...values) } : undefined;
  }, [years.data]);
  const bins = 'bins' in preview ? preview.bins : [];
  const first = range?.first ?? bins[0]?.year ?? new Date().getFullYear();
  const last = range?.last ?? bins.at(-1)?.year ?? first;
  const start = from ? Number(from) : first;
  const end = to ? Number(to) : last;
  const clamp = (n: number) => Math.min(last, Math.max(first, n || first));
  const max = Math.max(...bins.map((b) => b.count), 1);
  const counts = new Map(bins.map((b) => [b.year, b.count]));
  const visible = bins.reduce((n, b) => n + (b.year >= start && b.year <= end ? b.count : 0), 0);
  return (
    <View style={{ gap: 12 }}>
      <View className="flex-row items-center justify-between">
        <Text className="font-semibold text-relisten-blue-200">Years</Text>
        <Text className="text-sm text-gray-300">
          {'message' in preview
            ? preview.message
            : visible.toLocaleString() + (visible === 1 ? ' show' : ' shows')}
        </Text>
      </View>
      {last > first && (
        <View>
          <View style={{ marginHorizontal: 14, columnGap: 1 }} className="h-12 flex-row items-end">
            {Array.from({ length: last - first + 1 }, (_, i) => first + i).map((y) => (
              <View
                key={y}
                className={
                  y >= start && y <= end
                    ? 'flex-1 rounded-t-sm bg-relisten-blue-400'
                    : 'flex-1 rounded-t-sm bg-white/20'
                }
                style={{ height: (48 * (counts.get(y) ?? 0)) / max }}
              />
            ))}
          </View>
          <RangeSlider
            span={last - first}
            start={clamp(start) - first}
            end={clamp(end) - first}
            onMove={(edge, offset) => {
              const value = Math.round(offset) + first;
              if (edge === 'start') setFrom(String(Math.min(clamp(end), clamp(value))));
              else setTo(String(Math.max(clamp(start), clamp(value))));
            }}
          />
          <View className="flex-row justify-between">
            <Text className="text-sm text-gray-300">{first}</Text>
            <Text className="text-sm text-gray-300">{last}</Text>
          </View>
        </View>
      )}
      <View style={{ gap: 8 }} className="flex-row flex-wrap">
        <YearField label="From year" value={from} base={start} change={setFrom} />
        <YearField label="To year" value={to} base={end} change={setTo} />
      </View>
      <View className="flex-row justify-between">
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setFrom('');
            setTo('');
          }}
          className="py-2"
        >
          <Text className="text-relisten-blue-200">All years</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            const y = from || to || String(bins.at(-1)?.year ?? last);
            setFrom(y);
            setTo(y);
          }}
          className="py-2"
        >
          <Text className="text-relisten-blue-200">Single year</Text>
        </Pressable>
      </View>
    </View>
  );
}
