import { useLocalSearchParams } from 'expo-router';
import ArtistPage from '../index';

export default function Page() {
  const { year } = useLocalSearchParams<{ year: string }>();
  return <ArtistPage year={year} />;
}
