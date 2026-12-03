import { Platform } from 'react-native';

/**
 * Rewind opens full screen on phones and as a phone-shaped window on iPad,
 * where full-screen cards stretch. The route's presentation and the screen's
 * layout both read this.
 */
export const REWIND_IN_WINDOW = Platform.OS === 'ios' && Platform.isPad;

/**
 * The size the iPad window lays cards out at: a current iPhone screen. The
 * cards are designed for this width, so the window scales the whole story to
 * fit rather than laying it out narrower.
 */
export const PHONE_SIZE = { width: 402, height: 874 };
