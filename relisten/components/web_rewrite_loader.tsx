import { usePathname, useRouter, useUnstableGlobalHref } from 'expo-router';
import { openRelistenWeb } from '@/relisten/util/open_relisten_web';
import { ActivityIndicator, View } from 'react-native';
import { RelistenText } from '@/relisten/components/relisten_text';
import { RelistenButton } from '@/relisten/components/relisten_button';

export function WebRewriteLoader({
  retry,
  unavailable,
}: {
  retry?: () => void;
  unavailable?: string;
}) {
  const href = useUnstableGlobalHref().replace(/^\/web\//, '/');
  const pathname = usePathname().replace(/^\/web/, '');
  const router = useRouter();

  return (
    <View className="flex-1 items-center justify-center bg-relisten-blue-900">
      <RelistenText className="pb-1 text-gray-300">{unavailable ?? 'Loading'}</RelistenText>
      <RelistenText numberOfLines={3} className="px-4 pb-4 text-center text-white">
        relisten.net{pathname}
      </RelistenText>
      {unavailable ? (
        retry && <RelistenButton onPress={retry}>Retry</RelistenButton>
      ) : (
        <ActivityIndicator size="large" color="white" />
      )}
      <RelistenButton
        className="mt-4"
        onPress={() => openRelistenWeb(`https://relisten.net${href}`)}
      >
        Open on web
      </RelistenButton>
      <RelistenButton className="mt-4" onPress={() => router.replace('/relisten/tabs')}>
        Go to all artists
      </RelistenButton>
    </View>
  );
}
