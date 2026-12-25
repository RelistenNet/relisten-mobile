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

module.exports = config;
