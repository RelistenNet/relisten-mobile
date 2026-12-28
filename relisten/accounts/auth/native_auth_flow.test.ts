import { describe, expect, it, vi } from 'vitest';

const captureEvent = vi.hoisted(() => vi.fn());
vi.mock('@sentry/react-native', () => ({
  withScope: (run: (scope: unknown) => void) => run({ addEventProcessor: vi.fn() }),
  captureEvent,
}));

const ios = vi.hoisted(() => ({
  Alert: { alert: vi.fn() },
  Linking: { addEventListener: vi.fn(), openURL: vi.fn() },
  AppState: { currentState: 'active', addEventListener: vi.fn() },
}));
vi.mock('react-native', () => ios);

const browser = vi.hoisted(() => ({
  openAuthSessionAsync: vi.fn(),
}));
vi.mock('expo-web-browser', () => browser);

vi.mock('expo-auth-session', () => ({
  TokenError: class TokenError extends Error {},
}));

vi.mock('./auth_client', async () => ({
  AuthFlowError: (await import('./auth_validation')).AuthFlowError,
}));
vi.mock('expo-crypto', () => ({ getRandomValues: (bytes: Uint8Array) => bytes }));

vi.mock('./pkce_transaction', () => ({
  clearPendingAuthTransaction: vi.fn().mockResolvedValue(undefined),
  isExpiredAuthTransaction: vi.fn(),
  readPendingAuthTransaction: vi.fn(),
  writePendingAuthTransaction: vi.fn(),
}));

import { readPendingAuthTransaction } from './pkce_transaction';
import { NativeAuthFlow } from './native_auth_flow';

describe('NativeAuthFlow', () => {
  function makeFlow() {
    const transaction = {
      expiresAt: new Date(Date.now() + 600000).toISOString(),
      state: 'test',
      provider: 'apple',
      redirectUri: 'https://relisten.net/auth/mobile/ios/callback',
    };
    const authClient = {
      config: { useUniversalLinkCallback: true },
      prepareAuthorization: vi.fn().mockResolvedValue({
        authorizationUrl: 'https://auth.relisten.net/connect/authorize',
        transaction,
      }),
    };
    return new NativeAuthFlow(authClient as never);
  }

  it.each([
    'https://relisten.net/auth/mobile/ios/callback',
    'net.relisten.mobile:/auth/mobile/ios/callback',
  ])('accepts only the pending browser retry at %s', async (address) => {
    captureEvent.mockClear();
    browser.openAuthSessionAsync.mockResolvedValue({
      type: 'cancel',
      error: 'ASWebAuthenticationSessionErrorDomain error 3. https://example.org/?code=secret',
    });
    ios.Alert.alert.mockImplementation((_, __, buttons) => buttons[1].onPress());
    const remove = vi.fn();
    ios.AppState.addEventListener.mockReturnValue({ remove });
    ios.Linking.addEventListener.mockReturnValue({ remove });
    const callback = address + '?code=test&state=test';
    ios.Linking.openURL.mockImplementation(async () => {
      const receive = ios.Linking.addEventListener.mock.lastCall![1];
      receive({ url: callback.replace('state=test', 'state=old') });
      receive({ url: callback.replace(address, 'https://example.org/auth/mobile/ios/callback') });
      receive({ url: callback });
    });

    await expect(makeFlow().open('apple')).resolves.toEqual({
      type: 'callback',
      callbackUrl: callback,
    });
    expect(captureEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        tags: {
          'auth.provider': 'apple',
          'auth.session_error': 'invalid_presentation_context',
          'auth.outcome': 'callback',
        },
      })
    );
    expect(JSON.stringify(captureEvent.mock.calls)).not.toMatch(/secret|https:|state=|code=/);
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it('reports an unrecognized iOS description without sending it or opening a declined retry', async () => {
    captureEvent.mockClear();
    ios.Linking.openURL.mockClear();
    browser.openAuthSessionAsync.mockResolvedValueOnce({ type: 'cancel', error: 'code=private' });
    ios.Alert.alert.mockImplementationOnce((_, __, buttons) => buttons[0].onPress());

    await expect(makeFlow().open('apple')).resolves.toEqual({ type: 'cancelled' });
    expect(ios.Linking.openURL).not.toHaveBeenCalled();
    expect(captureEvent.mock.calls[0][0].tags).toMatchObject({
      'auth.session_error': 'unclassified',
      'auth.outcome': 'declined',
    });
    expect(JSON.stringify(captureEvent.mock.calls)).not.toContain('private');
  });

  it('offers the Safari workaround after returning from a browser without a callback', async () => {
    vi.useFakeTimers();
    try {
      browser.openAuthSessionAsync.mockResolvedValueOnce({ type: 'cancel' });
      ios.Alert.alert.mockImplementationOnce((_, __, buttons) => buttons[1].onPress());
      ios.Linking.addEventListener.mockReturnValue({ remove: vi.fn() });
      ios.AppState.addEventListener.mockReturnValue({ remove: vi.fn() });
      ios.Linking.openURL.mockImplementationOnce(async () => {
        ios.AppState.addEventListener.mock.lastCall![1]('active');
      });
      const check = expect(makeFlow().open('google')).rejects.toThrow(/Safari/);
      await vi.runAllTimersAsync();
      await check;
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps normal cancellation quiet', async () => {
    captureEvent.mockClear();
    ios.Alert.alert.mockClear();
    vi.useFakeTimers();
    try {
      browser.openAuthSessionAsync.mockImplementationOnce(async () => {
        vi.advanceTimersByTime(3000);
        return { type: 'cancel' };
      });
      await expect(makeFlow().open('google')).resolves.toEqual({ type: 'cancelled' });
      expect(captureEvent).not.toHaveBeenCalled();
      expect(ios.Alert.alert).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the production iOS callback as a universal link', async () => {
    browser.openAuthSessionAsync.mockResolvedValue({
      type: 'success',
      url: 'https://relisten.net/auth/mobile/ios/callback?code=test&state=test',
    });

    await makeFlow().open('google');

    expect(browser.openAuthSessionAsync).toHaveBeenCalledWith(
      'https://auth.relisten.net/connect/authorize',
      'https://relisten.net/auth/mobile/ios/callback',
      { preferUniversalLinks: true }
    );
  });
});

describe('iOS callback exchange', () => {
  const config = {
    useUniversalLinkCallback: true,
    issuer: 'https://auth.relisten.net',
    clientId: 'relisten-mobile-ios',
    redirectUri: 'https://relisten.net/auth/mobile/ios/callback',
  };
  const callback = config.redirectUri + '?code=private&state=secret';
  function setup() {
    captureEvent.mockClear();
    const exchangeCallback = vi.fn().mockResolvedValue({ subject: 'listener' });
    vi.mocked(readPendingAuthTransaction).mockResolvedValue({
      state: 'available',
      value: {
        ...config,
        version: 1,
        transactionId: 'transaction',
        provider: 'google',
        state: 'secret',
        nonce: 'nonce',
        codeVerifier: 'verifier',
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 600000).toISOString(),
      },
    });
    const flow = new NativeAuthFlow({ config, exchangeCallback } as never);
    return { flow, exchangeCallback };
  }

  it('waits for the app to be active before exchanging a browser callback exactly once', async () => {
    const { flow, exchangeCallback } = setup();
    ios.AppState.currentState = 'background';
    const remove = vi.fn();
    ios.AppState.addEventListener.mockReturnValue({ remove });
    const result = flow.exchangeCallback(callback);
    await Promise.resolve();
    expect(exchangeCallback).not.toHaveBeenCalled();
    const change = ios.AppState.addEventListener.mock.lastCall![1];
    ios.AppState.currentState = 'inactive';
    change('inactive');
    await Promise.resolve();
    expect(exchangeCallback).not.toHaveBeenCalled();
    ios.AppState.currentState = 'active';
    change('active');
    await expect(result).resolves.toMatchObject({ subject: 'listener' });
    expect(exchangeCallback).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalled();
  });

  it('releases a stalled sign-in without sending a code in the background', async () => {
    vi.useFakeTimers();
    try {
      const { flow, exchangeCallback } = setup();
      ios.AppState.currentState = 'inactive';
      const remove = vi.fn();
      ios.AppState.addEventListener.mockReturnValue({ remove });
      const check = expect(flow.exchangeCallback(callback)).rejects.toMatchObject({
        code: 'foreground_timeout',
      });
      await vi.runAllTimersAsync();
      await check;
      expect(exchangeCallback).not.toHaveBeenCalled();
      expect(remove).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['cancelled', 'cancelled'],
    ['The network connection was lost.', 'connection_lost'],
  ])('gives a fresh sign-in path for %s without replaying the code', async (message, category) => {
    const { flow, exchangeCallback } = setup();
    ios.AppState.currentState = 'active';
    exchangeCallback.mockRejectedValueOnce(new Error('fetch failed: ' + message + ' ' + callback));
    await expect(flow.exchangeCallback(callback)).rejects.toThrow(/sign in again/i);
    expect(exchangeCallback).toHaveBeenCalledTimes(1);
    expect(captureEvent.mock.calls[0][0].tags['auth.exchange_error']).toBe(category);
    expect(JSON.stringify(captureEvent.mock.calls)).not.toMatch(
      /private|secret|https:|fetch failed/
    );
  });
});
