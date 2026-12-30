import { Stack } from 'expo-router';
import { ScrollView } from 'react-native';
import { RelistenAbout } from '@/relisten/components/about';
import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';

export default function AboutPage() {
  const scrollProps = usePlayerBottomScrollViewProps();
  return (
    <ScrollView {...scrollProps}>
      <Stack.Screen options={{ title: 'About Relisten' }} />
      <RelistenAbout />
    </ScrollView>
  );
}
