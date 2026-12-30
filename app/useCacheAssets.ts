import { Asset } from 'expo-asset';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import ToolbarRelisten from '@/assets/toolbar_relisten.png';

export default function useCacheAssets() {
  // Android renders the bundled drawable directly. No file copy is needed before first paint.
  const [isAppReady, setIsAppReady] = useState(Platform.OS === 'android');

  useEffect(() => {
    if (Platform.OS === 'android') return;

    void Asset.fromModule(ToolbarRelisten)
      .downloadAsync()
      .catch((error) => console.warn(error))
      .finally(() => setIsAppReady(true));
  }, []);

  return isAppReady;
}
