import type { ReactNode } from 'react';
import { View } from 'react-native';
import Plur from './plur';
import { RelistenText } from './relisten_text';

export function YearHeader({
  year,
  shows,
  secondaryCount,
}: {
  year?: string;
  shows?: number;
  secondaryCount: ReactNode;
}) {
  return (
    <View className="flex w-full flex-col items-center gap-1 py-2">
      <RelistenText className="w-full text-center text-4xl font-bold text-white">
        {year}
      </RelistenText>
      <RelistenText className="text-l w-full text-center italic text-gray-400">
        <Plur word="show" count={shows} /> &middot;&nbsp;
        {secondaryCount}
      </RelistenText>
    </View>
  );
}
