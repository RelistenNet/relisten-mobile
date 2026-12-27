// Learn more https://docs.expo.io/guides/customizing-metro
// const { getDefaultConfig } = require('expo/metro-config');
//
// const config = getDefaultConfig(__dirname);
//
// module.exports = config;

const { getSentryExpoConfig } = require('@sentry/react-native/metro');
const maskCatalogClientKey = require('./tooling/catalog_client_key.cjs');

// Direct Expo exports see dotenv. Release builds receive only the masked bytes.
if (!process.env.EXPO_PUBLIC_RELISTEN_CLIENT_KEY_BYTES) {
  const key = process.env.RELISTEN_MOBILE_CLIENT_KEY;
  if (key || process.env.NODE_ENV === 'production') {
    process.env.EXPO_PUBLIC_RELISTEN_CLIENT_KEY_BYTES = maskCatalogClientKey(key);
  }
}

const config = getSentryExpoConfig(__dirname);

// RN 0.89's LogBox uses synchronous safe-area events. Displaying a warning
// can then run pending Realm reads on the UI thread and abort the app.
// Use RN's previous safe-area component only for the development overlay.
const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, name, platform) => {
  if (
    context.dev &&
    context.originModulePath.includes('/react-native/Libraries/LogBox/') &&
    name.endsWith('/SafeAreaView_INTERNAL_DO_NOT_USE')
  ) {
    name = 'react-native/Libraries/Components/SafeAreaView/SafeAreaView';
  }
  return (resolveRequest ?? context.resolveRequest)(context, name, platform);
};

module.exports = config;
