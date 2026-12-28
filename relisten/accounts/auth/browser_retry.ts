import { Alert, AppState, Linking } from 'react-native';
import { AuthFlowError, type PreparedAuthorization } from './auth_client';
import { isIosBrowserReturn } from './ios_browser_return';
import { reportSignInInterruption } from './sign_in_diagnostics';

function confirmBrowserRetry() {
  return new Promise<boolean>((resolve) => {
    Alert.alert('Sign-in closed', 'Would you like to try signing in through your browser?', [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Open Browser', onPress: () => resolve(true) },
    ]);
  });
}

export async function retryInBrowser(
  authorization: PreparedAuthorization,
  elapsedMs: number,
  description: unknown
) {
  const provider = authorization.transaction.provider;
  if (!(await confirmBrowserRetry())) {
    reportSignInInterruption(provider, elapsedMs, description, 'declined');
    return null;
  }

  let url: string | null;
  try {
    url = await openInBrowser(authorization);
  } catch (error) {
    reportSignInInterruption(provider, elapsedMs, description, 'browser_failed');
    throw error;
  }
  reportSignInInterruption(provider, elapsedMs, description, url ? 'callback' : 'no_callback');
  if (!url) {
    throw new AuthFlowError(
      'Sign-in did not finish. If you saw a 404 page, try setting Safari as your default browser, then sign in again.',
      'browser_no_callback',
      false,
      true
    );
  }
  return url;
}

// A warm callback bypasses Expo Router in +native-intent. On cold start the
// callback route reads the same pending transaction from secure storage.
async function openInBrowser({
  authorizationUrl,
  transaction,
}: PreparedAuthorization): Promise<string | null> {
  let returnTimer: ReturnType<typeof setTimeout> | undefined;
  let finish!: (result: string | null) => void;
  const result = new Promise<string | null>((resolve) => {
    finish = resolve;
  });
  const expiry = setTimeout(
    () => finish(null),
    Math.max(0, Date.parse(transaction.expiresAt) - Date.now())
  );
  const links = Linking.addEventListener('url', ({ url }) => {
    if (
      (url.startsWith(transaction.redirectUri + '?') ||
        isIosBrowserReturn(url, transaction.redirectUri)) &&
      new URL(url).searchParams.get('state') === transaction.state
    ) {
      finish(url);
    }
  });
  const states = AppState.addEventListener('change', (state) => {
    clearTimeout(returnTimer);
    if (state === 'active') {
      // iOS can foreground the app just before delivering the universal link.
      returnTimer = setTimeout(() => finish(null), 1500);
    }
  });

  try {
    await Linking.openURL(authorizationUrl).catch(() => {
      throw new AuthFlowError('Could not open your browser. Try again.', 'browser_unavailable');
    });
    return await result;
  } finally {
    clearTimeout(returnTimer);
    clearTimeout(expiry);
    links.remove();
    states.remove();
  }
}
