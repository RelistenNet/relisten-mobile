/**
 * Every build talks to production services by default, development builds
 * included. `EXPO_PUBLIC_RELISTEN_SERVICES=local` (`yarn start:local`) points a
 * development build's catalog API and accounts at the local servers from
 * ../RelistenApi instead; see the README. A service's own
 * `EXPO_PUBLIC_RELISTEN_*` origin still overrides either default.
 */
export function usesLocalServices(): boolean {
  return __DEV__ && process.env.EXPO_PUBLIC_RELISTEN_SERVICES?.trim() === 'local';
}
