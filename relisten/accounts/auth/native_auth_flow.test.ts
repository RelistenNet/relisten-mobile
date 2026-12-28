import { describe, expect, it, vi } from 'vitest';

const captureEvent = vi.hoisted(() => vi.fn());
vi.mock('@sentry/react-native', () => ({
  withScope: (run: (scope: unknown) => void) => run({ addEventProcessor: vi.fn() }),
  captureEvent,
}));

const ios = vi.hoisted(() => ({
  Alert: { alert: vi.fn() },
  Linking: { addEventListener: vi.fn(), openURL: vi.fn() },
  AppState: { addEventListener: vi.fn() },
}));
vi.mock('react-native', () => ios);

const browser = vi.hoisted(() => ({
  openAuthSessionAsync: vi.fn(),
}));
vi.mock('expo-web-browser', () => browser);

vi.mock('expo-auth-session', () => ({
  TokenError: class TokenError extends Error {},
}));

vi.mock('./auth_client', () => ({
  AuthFlowError: class AuthFlowError extends Error {},
}));

vi.mock('./pkce_transaction', () => ({
  clearPendingAuthTransaction: vi.fn().mockResolvedValue(undefined),
  isExpiredAuthTransaction: vi.fn(),
  readPendingAuthTransaction: vi.fn(),
  writePendingAuthTransaction: vi.fn(),
}));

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

  it('offers a browser retry when iOS immediately cancels and accepts only the pending callback', async () => {
    browser.openAuthSessionAsync.mockResolvedValue({
      type: 'cancel',
      error: 'ASWebAuthenticationSessionErrorDomain error 3. https://example.org/?code=secret',
    });
    ios.Alert.alert.mockImplementation((_, __, buttons) => buttons[1].onPress());
    const remove = vi.fn();
    ios.AppState.addEventListener.mockReturnValue({ remove });
    ios.Linking.addEventListener.mockReturnValue({ remove });
    const callback = 'https://relisten.net/auth/mobile/ios/callback?code=test&state=test';
    ios.Linking.openURL.mockImplementation(async () => {
      const receive = ios.Linking.addEventListener.mock.lastCall![1];
      receive({ url: callback.replace('state=test', 'state=old') });
      receive({ url: callback.replace('relisten.net', 'example.org') });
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
