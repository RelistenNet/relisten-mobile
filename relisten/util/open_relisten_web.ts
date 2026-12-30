import { getCustomTabsSupportingBrowsersAsync, openBrowserAsync } from 'expo-web-browser';
import { Platform } from 'react-native';
import { showToast } from '@/relisten/components/toast';

export async function openRelistenWeb(url: string) {
  try {
    if (Platform.OS !== 'android') {
      await openBrowserAsync(url);
      return;
    }

    // An implicit Android intent for relisten.net can open this app again.
    const browsers = await getCustomTabsSupportingBrowsersAsync();
    const browserPackage =
      browsers.preferredBrowserPackage ??
      browsers.defaultBrowserPackage ??
      browsers.browserPackages[0];
    if (!browserPackage) {
      showToast('No browser available.');
      return;
    }
    await openBrowserAsync(url, { browserPackage });
  } catch {
    showToast('Could not open this link.');
  }
}
