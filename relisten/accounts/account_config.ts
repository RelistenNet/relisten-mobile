import { Platform } from 'react-native';
import { usesLocalServices } from '@/relisten/util/service_target';

export interface AccountRuntimeConfig {
  issuer: string;
  accountsOrigin: string;
  clientId: string;
  redirectUri: string;
  useUniversalLinkCallback: boolean;
}

function configuredValue(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : fallback;
}

function withoutTrailingSlash(value: string) {
  return value.replace(/\/$/, '');
}

function assertSecureOrigin(value: string, label: string) {
  const parsed = new URL(value);

  if (
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error(`${label} must be an origin without a path, query, or fragment`);
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(`${label} must use HTTPS`);
  }
}

export function getAccountRuntimeConfig(): AccountRuntimeConfig {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
    throw new Error('Relisten account sign-in is available only on iOS and Android');
  }

  const platform = Platform.OS;
  const localIssuer = 'https://localhost:5443';
  const localAccountsOrigin = 'https://accounts.relisten.localhost:5443';
  const productionIssuer = 'https://auth.relisten.net';
  const productionAccountsOrigin = 'https://accounts.relisten.net';
  const local = usesLocalServices();
  const issuer = withoutTrailingSlash(
    configuredValue(
      process.env.EXPO_PUBLIC_RELISTEN_AUTH_ISSUER,
      local ? localIssuer : productionIssuer
    )
  );
  const accountsOrigin = withoutTrailingSlash(
    configuredValue(
      process.env.EXPO_PUBLIC_RELISTEN_ACCOUNTS_ORIGIN,
      local ? localAccountsOrigin : productionAccountsOrigin
    )
  );
  // Production registers only the claimed HTTPS callbacks and the release client
  // IDs, so a development build pointed at production auth signs in the same
  // way a release build does.
  const usesProductionAuth = issuer === productionIssuer;
  const clientId = configuredValue(
    platform === 'ios'
      ? process.env.EXPO_PUBLIC_RELISTEN_OIDC_IOS_CLIENT_ID
      : process.env.EXPO_PUBLIC_RELISTEN_OIDC_ANDROID_CLIENT_ID,
    usesProductionAuth ? `relisten-mobile-${platform}` : `relisten-mobile-${platform}-dev`
  );
  const useUniversalLinkCallback = usesProductionAuth && platform === 'ios';
  const redirectUri = usesProductionAuth
    ? `https://relisten.net/auth/mobile/${platform}/callback`
    : `net.relisten.mobile:/oauth2redirect/${platform}`;

  assertSecureOrigin(issuer, 'Relisten auth issuer');
  assertSecureOrigin(accountsOrigin, 'Relisten accounts origin');

  return {
    issuer,
    accountsOrigin,
    clientId,
    redirectUri,
    useUniversalLinkCallback,
  };
}
