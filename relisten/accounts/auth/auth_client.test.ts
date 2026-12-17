import { beforeEach, describe, expect, it, vi } from 'vitest';

const authSession = vi.hoisted(() => ({
  requestConfigs: [] as Record<string, unknown>[],
}));

vi.mock('expo-auth-session', () => ({
  AuthRequest: class AuthRequest {
    state = 'test-state';
    codeVerifier = 'test-code-verifier';

    constructor(config: Record<string, unknown>) {
      authSession.requestConfigs.push(config);
    }

    getAuthRequestConfigAsync = vi.fn().mockResolvedValue(undefined);
    makeAuthUrlAsync = vi.fn().mockResolvedValue('https://auth.relisten.net/connect/authorize');
  },
  CodeChallengeMethod: { S256: 'S256' },
  Prompt: { SelectAccount: 'select_account' },
  ResponseType: { Code: 'code' },
  exchangeCodeAsync: vi.fn(),
  fetchDiscoveryAsync: vi.fn().mockResolvedValue({
    authorizationEndpoint: 'https://auth.relisten.net/connect/authorize',
    tokenEndpoint: 'https://auth.relisten.net/connect/token',
    revocationEndpoint: 'https://auth.relisten.net/connect/revoke',
    discoveryDocument: { issuer: 'https://auth.relisten.net' },
  }),
  refreshAsync: vi.fn(),
}));

vi.mock('expo-crypto', () => ({
  getRandomBytesAsync: vi.fn().mockResolvedValue(new Uint8Array(32)),
  getRandomValues: (bytes: Uint8Array) => bytes,
}));

vi.mock('@/relisten/util/logging', () => ({
  log: {
    extend: () => ({ warn: vi.fn() }),
  },
}));

vi.mock('./pkce_transaction', () => ({
  authTransactionExpiry: (createdAt: Date) => new Date(createdAt.getTime() + 10 * 60 * 1000),
}));

import { refreshAsync, type TokenResponse } from 'expo-auth-session';
import { AccountAuthClient } from './auth_client';
import { AccountProvider } from './account_auth_types';

function createClient() {
  return new AccountAuthClient({
    issuer: 'https://auth.relisten.net',
    accountsOrigin: 'https://accounts.relisten.net',
    clientId: 'relisten-mobile-ios',
    redirectUri: 'https://relisten.net/auth/mobile/ios/callback',
    useUniversalLinkCallback: true,
  });
}

beforeEach(() => {
  authSession.requestConfigs.length = 0;
});

describe('AccountAuthClient', () => {
  const stored = {
    version: 1 as const,
    issuer: 'https://auth.relisten.net',
    clientId: 'relisten-mobile-ios',
    userId: 'listener',
    nativeSessionId: 'session',
    refreshToken: 'original',
  };

  it('recovers a lost rotation response with the same credential', async () => {
    vi.mocked(refreshAsync)
      .mockReset()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce({
        refreshToken: 'replacement',
        accessToken: 'access',
        issuedAt: 100,
        expiresIn: 3600,
      } as TokenResponse);

    await expect(createClient().refresh(stored)).resolves.toMatchObject({
      refreshToken: 'replacement',
    });
    expect(vi.mocked(refreshAsync).mock.calls[1]).toEqual(vi.mocked(refreshAsync).mock.calls[0]);
  });

  it('preserves an OAuth rejection without retrying it', async () => {
    const rejection = Object.assign(new Error('Invalid grant'), {
      code: 'invalid_grant',
    });
    vi.mocked(refreshAsync).mockReset().mockRejectedValueOnce(rejection);

    await expect(createClient().refresh(stored)).rejects.toBe(rejection);
    expect(refreshAsync).toHaveBeenCalledTimes(1);
  });

  it.each<AccountProvider>(['apple', 'google'])(
    'requires explicit account selection for %s authorization',
    async (provider) => {
      await createClient().prepareAuthorization(provider);

      expect(authSession.requestConfigs).toHaveLength(1);
      expect(authSession.requestConfigs[0]).toMatchObject({
        prompt: 'select_account',
        extraParams: {
          provider,
        },
      });
    }
  );

  it('binds the authorization request and transaction to the configured redirect', async () => {
    const authorization = await createClient().prepareAuthorization('google');

    expect(authSession.requestConfigs).toHaveLength(1);
    expect(authSession.requestConfigs[0]).toMatchObject({
      redirectUri: 'https://relisten.net/auth/mobile/ios/callback',
    });
    expect(authorization.transaction.redirectUri).toBe(
      'https://relisten.net/auth/mobile/ios/callback'
    );
  });
});
