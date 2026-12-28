import * as Sentry from '@sentry/react-native';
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

export function reportSignInInterruption(
  provider: AccountProvider,
  elapsedMs: number,
  description: unknown,
  outcome: 'session_rejected' | 'declined' | 'callback' | 'no_callback' | 'browser_failed'
) {
  Sentry.withScope((scope) => {
    // Auth URLs can also appear in navigation and network breadcrumbs.
    scope.addEventProcessor((event) => ({ ...event, breadcrumbs: [], request: undefined }));
    Sentry.captureEvent({
      message: 'iOS sign-in session interrupted',
      level: 'warning',
      tags: {
        'auth.provider': provider,
        'auth.session_error': sessionFailure(description),
        'auth.outcome': outcome,
      },
      extra: { sessionDurationMs: elapsedMs },
    });
  });
}
