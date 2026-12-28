import { AppState } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { retryInBrowser } from './browser_retry';
import { reportSignInInterruption, reportExchangeFailure } from './sign_in_diagnostics';
import { TokenError } from 'expo-auth-session';
import { AccountProvider } from './account_auth_types';
import { AccountAuthClient, AuthFlowError, CandidateTokenSet } from './auth_client';
import {
  clearPendingAuthTransaction,
  isExpiredAuthTransaction,
  readPendingAuthTransaction,
  writePendingAuthTransaction,
} from './pkce_transaction';

export type BrowserAuthorizationResult =
  | { type: 'cancelled' }
  | { type: 'callback'; callbackUrl: string };

// iOS can deliver the universal link before the app has resumed.
function waitForForeground() {
  return new Promise<void>((resolve, reject) => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        clearTimeout(timeout);
        subscription.remove();
        resolve();
      }
    });
    const timeout = setTimeout(() => {
      subscription.remove();
      reject(
        new AuthFlowError(
          'Relisten could not resume sign-in. Please sign in again.',
          'foreground_timeout',
          false,
          true
        )
      );
    }, 15000);
  });
}

export class NativeAuthFlow {
  constructor(private readonly authClient: AccountAuthClient) {}

  async open(provider: AccountProvider): Promise<BrowserAuthorizationResult> {
    try {
      const authorization = await this.authClient.prepareAuthorization(provider);
      await writePendingAuthTransaction(authorization.transaction);
      const startedAt = Date.now();
      const useUniversalLinks = this.authClient.config.useUniversalLinkCallback;
      const result = await WebBrowser.openAuthSessionAsync(
        authorization.authorizationUrl,
        authorization.transaction.redirectUri,
        { preferUniversalLinks: useUniversalLinks }
      ).catch((error) => {
        if (useUniversalLinks) {
          reportSignInInterruption(provider, Date.now() - startedAt, undefined, 'session_rejected');
        }
        throw error;
      });

      if (result.type === 'cancel' || result.type === 'dismiss') {
        // Expo 58 also reports iOS presentation failures as cancellation.
        // Offer a choice only when the session closed before normal interaction.
        const elapsedMs = Date.now() - startedAt;
        if (useUniversalLinks && result.type === 'cancel' && elapsedMs < 1000) {
          const callbackUrl = await retryInBrowser(
            authorization,
            elapsedMs,
            'error' in result ? result.error : undefined
          );
          if (callbackUrl) return { type: 'callback', callbackUrl };
        }
        await clearPendingAuthTransaction();
        return { type: 'cancelled' };
      }

      if (result.type !== 'success') {
        await clearPendingAuthTransaction();
        throw new AuthFlowError('The system browser did not finish sign-in.', 'browser_incomplete');
      }

      return { type: 'callback', callbackUrl: result.url };
    } catch (error) {
      await clearPendingAuthTransaction().catch(() => undefined);
      throw error;
    }
  }

  async exchangeCallback(callbackUrl: string): Promise<CandidateTokenSet | 'cancelled'> {
    const pending = await readPendingAuthTransaction();

    if (pending.state === 'temporarilyUnavailable') {
      throw new AuthFlowError(
        'Unlock this device to finish Relisten sign-in.',
        'credentials_temporarily_unavailable'
      );
    }

    if (pending.state === 'missing' || isExpiredAuthTransaction(pending.value)) {
      await clearPendingAuthTransaction();
      throw new AuthFlowError(
        'This sign-in attempt expired. Try again.',
        'auth_transaction_expired'
      );
    }

    if (
      pending.value.issuer !== this.authClient.config.issuer ||
      pending.value.clientId !== this.authClient.config.clientId ||
      pending.value.redirectUri !== this.authClient.config.redirectUri
    ) {
      await clearPendingAuthTransaction().catch(() => undefined);
      throw new AuthFlowError(
        'This sign-in attempt belongs to another app configuration.',
        'auth_transaction_mismatch'
      );
    }

    const ios = this.authClient.config.useUniversalLinkCallback;
    const startedAt = Date.now();
    const initialState = ios ? (AppState.currentState ?? null) : null;
    let exchangeStartedAt: number | undefined;
    try {
      if (ios && initialState !== 'active') {
        await waitForForeground();
        if (isExpiredAuthTransaction(pending.value)) {
          throw new AuthFlowError(
            'This sign-in attempt expired. Try again.',
            'auth_transaction_expired'
          );
        }
      }
      exchangeStartedAt = Date.now();
      return await this.authClient.exchangeCallback(callbackUrl, pending.value);
    } catch (error) {
      // Preserve the verifier across transport failures, as the code may still be usable.
      if (error instanceof AuthFlowError || error instanceof TokenError) {
        await clearPendingAuthTransaction().catch(() => undefined);
        if (error instanceof AuthFlowError && error.cancelled) return 'cancelled';
      }
      if (ios) {
        reportExchangeFailure(
          pending.value.provider,
          initialState,
          startedAt,
          exchangeStartedAt,
          error
        );
        // The server may already have consumed the one-time code.
        if (error instanceof Error && error.message.startsWith('fetch failed:')) {
          throw new AuthFlowError(
            'Sign-in was interrupted. Check your connection and sign in again.',
            'sign_in_connection_interrupted',
            false,
            true
          );
        }
      }
      throw error;
    }
  }
}
