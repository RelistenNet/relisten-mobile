// The recovery page can hand the code back through the app scheme. The token
// exchange still uses the HTTPS redirect that started the authorization.
export function isIosBrowserReturn(url: string, redirectUri: string) {
  return (
    redirectUri === 'https://relisten.net/auth/mobile/ios/callback' &&
    url.startsWith('net.relisten.mobile:/auth/mobile/ios/callback?')
  );
}
