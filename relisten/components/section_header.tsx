import { Link, type Href } from 'expo-router';
import { TouchableOpacity, View, ViewProps } from 'react-native';
import React, { PropsWithChildren } from 'react';
import { RelistenText } from './relisten_text';
import { tw } from '@/relisten/util/tw';

/**
 * A section's title bar. With `seeAll`, a "See All ›" link on the right opens
 * the full list.
 */
export const SectionHeader: React.FC<
  PropsWithChildren<{ title?: string; seeAll?: Href } & ViewProps>
> = ({ title, seeAll, className, children, ...props }) => {
  let inner = children;

  if (title) {
    inner = <RelistenText className="text-m font-bold">{title}</RelistenText>;
  }

  if (seeAll) {
    return (
      <View
        className={tw('flex flex-row items-center bg-relisten-blue-800 px-4 py-2', className)}
        {...props}
      >
        <View className="flex-1">{inner}</View>
        <Link href={seeAll} asChild>
          <TouchableOpacity accessibilityRole="button" hitSlop={8}>
            <RelistenText className="font-semibold text-gray-300">See All&nbsp;›</RelistenText>
          </TouchableOpacity>
        </Link>
      </View>
    );
  }

  return (
    <View className={tw('flex bg-relisten-blue-800 px-4 py-2', className)} {...props}>
      {inner}
    </View>
  );
};
