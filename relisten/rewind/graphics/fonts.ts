import { Platform } from 'react-native';

/**
 * Rewind's type, using fonts iOS already ships so nothing is downloaded or
 * bundled. They match the mockup's own fallbacks: a heavy condensed face for
 * big numbers and names, a marker for tape labels, a script for the
 * setlist, and a monospace for counters and captions. Android falls back to
 * its system equivalents.
 */
export const DISPLAY_FONT = Platform.select({
  ios: 'AvenirNextCondensed-Heavy',
  default: 'sans-serif-condensed',
});
export const DISPLAY_BOLD_FONT = Platform.select({
  ios: 'AvenirNextCondensed-Bold',
  default: 'sans-serif-condensed',
});
export const HAND_FONT = Platform.select({ ios: 'MarkerFelt-Wide', default: 'casual' });
export const SCRIPT_FONT = Platform.select({ ios: 'BradleyHandITCTT-Bold', default: 'cursive' });
export const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });
export const MONO_BOLD = Platform.select({ ios: 'Menlo-Bold', default: 'monospace' });
