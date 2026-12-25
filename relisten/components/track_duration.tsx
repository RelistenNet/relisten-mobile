import { RelistenText } from '@/relisten/components/relisten_text';
import { View } from 'react-native';

const timeStyles = {
  default: 'text-base text-gray-400',
  small: 'text-sm text-gray-300',
  scrubber: 'text-sm font-semibold leading-5 text-gray-300',
};

/** Reserve the width of `widest` in the same font so nearby labels stay put as the clock changes. */
export function TrackDuration({
  duration,
  variant = 'default',
  widest = '00:00',
  align = 'right',
}: {
  duration: string | undefined;
  variant?: keyof typeof timeStyles;
  /** The text whose width the column reserves, e.g. "00:00 AM" for a time of day. */
  widest?: string;
  align?: 'left' | 'right';
}) {
  const textProps = {
    cn: timeStyles[variant],
    maxFontSizeMultiplier: variant === 'scrubber' ? 1.8 : undefined,
  };

  return (
    <View className={align === 'left' ? 'items-start' : 'items-end'}>
      <RelistenText
        {...textProps}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ height: 0, opacity: 0 }}
      >
        {widest}
      </RelistenText>
      <RelistenText {...textProps}>{duration}</RelistenText>
    </View>
  );
}
