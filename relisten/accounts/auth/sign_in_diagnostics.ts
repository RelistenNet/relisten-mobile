import * as Sentry from '@sentry/react-native';
import { TokenError } from 'expo-auth-session';
import { AuthFlowError } from './auth_validation';
import type { AccountProvider } from './account_auth_types';

// Expo 58 exposes only a localized description for an iOS cancellation.
// Some descriptions include the NSError domain and code. Never send the text.
function sessionFailure(description: unknown) {
  if (typeof description !== 'string' || !description) return 'no_description';
  const code = /\bASWebAuthenticationSessionErrorDomain (?:error |Code=)([123])\b/i.exec(
    description
  )?.[1];
  switch (code) {
    case '1':
      return 'canceled_login';
    case '2':
      return 'missing_presentation_context';
    case '3':
      return 'invalid_presentation_context';
    default:
      return 'unclassified';
  }
}

function captureWarning(
  message: string,
  tags: Record<string, string>,
  extra: Record<string, number>
) {
  Sentry.withScope((scope) => {
    // Auth URLs can also appear in navigation and network breadcrumbs.
    scope.addEventProcessor((event) => ({ ...event, breadcrumbs: [], request: undefined }));
    Sentry.captureEvent({ message, level: 'warning', tags, extra });
  });
}

export function reportSignInInterruption(
  provider: AccountProvider,
  elapsedMs: number,
  description: unknown,
  outcome: 'session_rejected' | 'declined' | 'callback' | 'no_callback' | 'browser_failed'
) {
  captureWarning(
    'iOS sign-in session interrupted',
    {
      'auth.provider': provider,
      'auth.session_error': sessionFailure(description),
      'auth.outcome': outcome,
    },
    { sessionDurationMs: elapsedMs }
  );
}

function exchangeFailure(error: unknown) {
  if (error instanceof TokenError) return 'oauth_rejection';
  if (error instanceof AuthFlowError) {
    // Some AuthFlowError codes come directly from callback parameters.
    return error.code === 'foreground_timeout' ? 'foreground_timeout' : 'auth_flow';
  }
  if (error instanceof Error && error.message.startsWith('fetch failed:')) {
    if (/cancelled|canceled/i.test(error.message)) return 'cancelled';
    if (/network connection was lost/i.test(error.message)) return 'connection_lost';
    return 'network';
  }
  return 'unclassified';
}

export function reportExchangeFailure(
  provider: AccountProvider,
  initialState: string | null,
  startedAt: number,
  exchangeStartedAt: number | undefined,
  error: unknown
) {
  const now = Date.now();
  captureWarning(
    'iOS sign-in callback failed',
    {
      'auth.provider': provider,
      'auth.initial_state': initialState ?? 'unknown',
      'auth.exchange_error': exchangeFailure(error),
    },
    {
      foregroundWaitMs: (exchangeStartedAt ?? now) - startedAt,
      exchangeDurationMs: exchangeStartedAt === undefined ? 0 : now - exchangeStartedAt,
    }
  );
}
