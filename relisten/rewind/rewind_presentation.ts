import { Platform } from 'react-native';

/**
 * Rewind opens full screen on phones and as a phone-shaped window on iPad,
 * where full-screen cards stretch. The route's presentation and the screen's
 * layout both read this.
 */
export const REWIND_IN_WINDOW = Platform.OS === 'ios' && Platform.isPad;

/** Width over height of a current iPhone screen (402 × 874 points). */
export const PHONE_ASPECT = 402 / 874;
