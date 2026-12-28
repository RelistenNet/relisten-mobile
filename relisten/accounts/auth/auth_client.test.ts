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

import { exchangeCodeAsync, refreshAsync, type TokenResponse } from 'expo-auth-session';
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

describe('manual iOS browser return', () => {
  it('redeems the returned code with the original HTTPS redirect and verifier', async () => {
    const client = createClient();
    const { transaction } = await client.prepareAuthorization('google');
    const callback =
      'net.relisten.mobile:/auth/mobile/ios/callback?state=' +
      transaction.state +
      '&extra=ignored&code=manual-code';
    const identity = btoa(
      JSON.stringify({
        iss: transaction.issuer,
        aud: transaction.clientId,
        nonce: transaction.nonce,
        exp: Math.floor(Date.now() / 1000) + 60,
        sub: 'user_01hx3x56tafay8vvr14d2pf2db',
      })
    );
    vi.mocked(exchangeCodeAsync).mockResolvedValueOnce({
      idToken: 'header.' + identity + '.signature',
      refreshToken: 'refresh',
      accessToken: 'access',
      expiresIn: 3600,
      issuedAt: 100,
    } as TokenResponse);
    await expect(client.exchangeCallback(callback, transaction)).resolves.toMatchObject({
      accessToken: 'access',
    });
    expect(exchangeCodeAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'manual-code',
        redirectUri: 'https://relisten.net/auth/mobile/ios/callback',
        extraParams: { code_verifier: transaction.codeVerifier },
      }),
      expect.anything()
    );
  });

  it('rejects unrelated links and mismatched state before exchange', async () => {
    const client = createClient();
    const { transaction } = await client.prepareAuthorization('apple');
    const callback =
      'net.relisten.mobile:/auth/mobile/ios/callback?code=test&state=' + transaction.state;
    vi.mocked(exchangeCodeAsync).mockClear();
    for (const url of [
      callback.replace('net.relisten.mobile:', 'relisten:'),
      callback.replace('/ios/', '/android/'),
      callback.replace(transaction.state, 'unrelated'),
    ]) {
      await expect(client.exchangeCallback(url, transaction)).rejects.toThrow();
    }
    await expect(
      client.exchangeCallback(callback, {
        ...transaction,
        redirectUri: 'https://relisten.net/auth/mobile/android/callback',
      })
    ).rejects.toThrow();
    expect(exchangeCodeAsync).not.toHaveBeenCalled();
  });
});
