import { RelistenText } from '@/relisten/components/relisten_text';
import { SectionHeader } from '@/relisten/components/section_header';
import { Link, type Href } from 'expo-router';
import { TouchableOpacity } from 'react-native';

/** A section title with "See All ›" on the right, like Library's Recent Listening. */
export function ExploreSectionHeader({ title, seeAll }: { title: string; seeAll?: Href }) {
  return (
    <SectionHeader className="flex-row items-center">
      <RelistenText className="flex-1 text-m font-bold">{title}</RelistenText>
      {seeAll && (
        <Link href={seeAll} asChild>
          <TouchableOpacity accessibilityRole="button" hitSlop={8}>
            <RelistenText className="font-semibold text-gray-300">See All&nbsp;›</RelistenText>
          </TouchableOpacity>
        </Link>
      )}
    </SectionHeader>
  );
}
