import { Stack, useLocalSearchParams } from 'expo-router';
import { useArtist } from '@/relisten/realm/models/artist_repo';
import { useAccountScope } from '@/relisten/accounts/account_context';
import { FinderScreen } from '@/relisten/show_finder/screen';
import { RelistenText } from '@/relisten/components/relisten_text';

export default function ShowFinder() {
  const { artistUuid } = useLocalSearchParams<{ artistUuid: string }>();
  const { data: artist, isNetworkLoading } = useArtist(artistUuid);
  const scope = useAccountScope();
  return (
    <>
      <Stack.Screen options={{ title: 'Show Finder', headerTransparent: false }} />
      {artist && artist.features().normalization ? (
        <FinderScreen key={artistUuid + scope.generation} artist={artist} />
      ) : (
        !isNetworkLoading && (
          <RelistenText className="p-4">Show Finder is unavailable for this artist.</RelistenText>
        )
      )}
    </>
  );
}
