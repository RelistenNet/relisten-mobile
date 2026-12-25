import dayjs from 'dayjs';
import { Pressable, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { Sheet } from './sheet';
import { sortTitle } from './sort';
import { describeSearch, type RecentSearch } from './history';

export function Recents({
  recent,
  choose,
  clear,
  close,
}: {
  recent: RecentSearch[];
  choose: (r: RecentSearch) => void;
  clear: () => void;
  close: () => void;
}) {
  return (
    <Sheet title="Recent searches" onClose={close}>
      <RelistenButton intent="outline" onPress={() => choose({ query: {}, labels: {} })}>
        Start a new search
      </RelistenButton>
      {recent.map((entry, i) => (
        <Pressable
          key={i}
          accessibilityRole="button"
          className="flex-row items-center border-b border-white/10 pb-4"
          onPress={() => choose(entry)}
        >
          <View className="flex-1 pr-3" style={{ gap: 6 }}>
            <Text className="font-semibold">{describeSearch(entry)}</Text>
            <View className="flex-row flex-wrap justify-between" style={{ columnGap: 12 }}>
              <Text className="text-sm text-gray-300">{sortTitle(entry.query, entry.labels)}</Text>
              {entry.lastUsedAt !== undefined && (
                <Text className="text-sm text-gray-300">{dayjs(entry.lastUsedAt).fromNow()}</Text>
              )}
            </View>
          </View>
          <MaterialIcons name="chevron-right" color="#65E2FF" size={22} />
        </Pressable>
      ))}
      {recent.length ? (
        <RelistenButton intent="outline" onPress={clear}>
          Clear history
        </RelistenButton>
      ) : (
        <Text className="text-gray-300">No recent searches on this device.</Text>
      )}
    </Sheet>
  );
}
