import ArchivoCondensedExtraBold from '@/assets/fonts/rewind/ArchivoCondensed-ExtraBold.ttf';
import ArchivoExtraCondensedBlack from '@/assets/fonts/rewind/ArchivoExtraCondensed-Black.ttf';
import CaveatBold from '@/assets/fonts/rewind/Caveat-Bold.ttf';
import JetBrainsMonoBold from '@/assets/fonts/rewind/JetBrainsMono-Bold.ttf';
import JetBrainsMonoRegular from '@/assets/fonts/rewind/JetBrainsMono-Regular.ttf';
import PermanentMarker from '@/assets/fonts/rewind/PermanentMarker-Regular.ttf';

/**
 * Rewind's type, bundled with the app and loaded when Rewind opens
 * (`REWIND_FONT_FILES` with expo-font's `useFonts`). The faces follow the
 * mockups:
 * - Archivo Extra Condensed Black for big numbers and names
 * - Archivo Condensed ExtraBold for lead-in lines
 * - Permanent Marker for tape labels
 * - Caveat Bold for the handwritten setlist
 * - JetBrains Mono for counters and captions
 *
 * Licenses sit beside the files in `assets/fonts/rewind`: SIL OFL 1.1 for
 * Archivo, Caveat and JetBrains Mono, Apache 2.0 for Permanent Marker.
 */
export const DISPLAY_FONT = 'RewindDisplay';
export const LEAD_FONT = 'RewindLead';
export const HAND_FONT = 'RewindMarker';
export const SCRIPT_FONT = 'RewindScript';
export const MONO = 'RewindMono';
export const MONO_BOLD = 'RewindMonoBold';

export const REWIND_FONT_FILES = {
  [DISPLAY_FONT]: ArchivoExtraCondensedBlack,
  [LEAD_FONT]: ArchivoCondensedExtraBold,
  [HAND_FONT]: PermanentMarker,
  [SCRIPT_FONT]: CaveatBold,
  [MONO]: JetBrainsMonoRegular,
  [MONO_BOLD]: JetBrainsMonoBold,
};
