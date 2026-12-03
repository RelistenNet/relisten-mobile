import { Text as NativeText, type TextProps } from 'react-native';

/**
 * Text for Rewind cards. Each card is a fixed layout sized to the story
 * viewport and to the 1080 × 1920 share image, so the system text size
 * (Dynamic Type, Android font scale) is ignored here: larger text would wrap
 * words and push content off the card. VoiceOver reads each card from a
 * one-line summary instead.
 */
export function Text(props: TextProps) {
  return <NativeText allowFontScaling={false} {...props} />;
}
