import Flex from '@/relisten/components/flex';
import type { PropsWithChildren } from 'react';
import { ScrollView } from 'react-native';

/** A horizontal row of cards, inset like the show trays on the Artists tab. */
export function ExploreTray({ children }: PropsWithChildren) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} className="py-2 pl-3">
      <Flex className="pr-3">{children}</Flex>
    </ScrollView>
  );
}
