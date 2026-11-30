import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const platform = vi.hoisted(() => ({ os: 'ios' }));

vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return platform.os;
    },
  },
}));

import { getAccountRuntimeConfig } from './account_config';

beforeEach(() => {
  platform.os = 'ios';
  vi.stubGlobal('__DEV__', false);
  vi.stubEnv('EXPO_PUBLIC_RELISTEN_AUTH_ISSUER', '');
  vi.stubEnv('EXPO_PUBLIC_RELISTEN_ACCOUNTS_ORIGIN', '');
  vi.stubEnv('EXPO_PUBLIC_RELISTEN_OIDC_IOS_CLIENT_ID', '');
  vi.stubEnv('EXPO_PUBLIC_RELISTEN_OIDC_ANDROID_CLIENT_ID', '');
  vi.stubEnv('EXPO_PUBLIC_RELISTEN_SERVICES', '');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('getAccountRuntimeConfig', () => {
  it('uses the claimed HTTPS callback for production iOS', () => {
    expect(getAccountRuntimeConfig()).toMatchObject({
      clientId: 'relisten-mobile-ios',
      redirectUri: 'https://relisten.net/auth/mobile/ios/callback',
      useUniversalLinkCallback: true,
    });
  });

  it('signs a development build in to production by default', () => {
    vi.stubGlobal('__DEV__', true);

    expect(getAccountRuntimeConfig()).toMatchObject({
      issuer: 'https://auth.relisten.net',
      accountsOrigin: 'https://accounts.relisten.net',
      clientId: 'relisten-mobile-ios',
      redirectUri: 'https://relisten.net/auth/mobile/ios/callback',
    });
  });

  it('keeps the private callback for local iOS development', () => {
    vi.stubGlobal('__DEV__', true);
    vi.stubEnv('EXPO_PUBLIC_RELISTEN_SERVICES', 'local');

    expect(getAccountRuntimeConfig()).toMatchObject({
      issuer: 'https://localhost:5443',
      accountsOrigin: 'https://accounts.relisten.localhost:5443',
      clientId: 'relisten-mobile-ios-dev',
      redirectUri: 'net.relisten.mobile:/oauth2redirect/ios',
      useUniversalLinkCallback: false,
    });
  });

  it('rejects plaintext account origins in development', () => {
    vi.stubGlobal('__DEV__', true);
    vi.stubEnv('EXPO_PUBLIC_RELISTEN_ACCOUNTS_ORIGIN', 'http://localhost:5443');

    expect(() => getAccountRuntimeConfig()).toThrow('Relisten accounts origin must use HTTPS');
  });

  it('does not enable universal-link preference for production Android', () => {
    platform.os = 'android';

    expect(getAccountRuntimeConfig()).toMatchObject({
      clientId: 'relisten-mobile-android',
      redirectUri: 'https://relisten.net/auth/mobile/android/callback',
      useUniversalLinkCallback: false,
    });
  });

  it('signs a development build in to production auth like a release build', () => {
    vi.stubGlobal('__DEV__', true);
    platform.os = 'android';
    vi.stubEnv('EXPO_PUBLIC_RELISTEN_AUTH_ISSUER', 'https://auth.relisten.net');
    vi.stubEnv('EXPO_PUBLIC_RELISTEN_ACCOUNTS_ORIGIN', 'https://accounts.relisten.net');

    expect(getAccountRuntimeConfig()).toMatchObject({
      clientId: 'relisten-mobile-android',
      redirectUri: 'https://relisten.net/auth/mobile/android/callback',
      useUniversalLinkCallback: false,
    });
  });
});
