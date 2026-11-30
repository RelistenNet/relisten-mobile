import { RelistenText } from '@/relisten/components/relisten_text';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { tw } from '@/relisten/util/tw';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import React, { type ComponentProps, type ReactNode } from 'react';
import { TouchableOpacity, type TouchableOpacityProps, View } from 'react-native';
import colors from 'tailwindcss/colors';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** One labeled fact on a playlist row: an icon and a short value. */
export interface PlaylistFact {
  icon: IconName;
  label: string;
  /** What VoiceOver reads when the icon carries meaning, such as "by alice". */
  spoken?: string;
  /** Audience facts use the accent color. */
  accent?: boolean;
}

type TouchableOpacityRef = React.ElementRef<typeof TouchableOpacity>;

/**
 * A playlist in a list, laid out by kind of information instead of one
 * subtitle string: the name, then the artists in it, then facts each with its
 * own icon (size, author, followers), and 30-day track plays as a figure on
 * the right. Own and public playlists share it so the lists read the same. It
 * keeps ListRow's frame (height, padding, ›) so the two line up.
 */
export const PlaylistRowLayout = React.forwardRef<
  TouchableOpacityRef,
  TouchableOpacityProps & {
    name: string;
    artists?: string;
    facts: ReadonlyArray<PlaylistFact>;
    /** Shown after the name, such as the favorite heart or the downloaded mark. */
    accessory?: ReactNode;
    /** What VoiceOver reads for the accessory, such as "Favorite" or "Downloaded". */
    accessoryLabels?: ReadonlyArray<string>;
    /** Track plays in the last 30 days, shown large on the right when there are any. */
    trackPlays30d?: number;
  }
>(({ name, artists, facts, accessory, accessoryLabels = [], trackPlays30d, ...props }, ref) => {
  const playsUnit = trackPlays30d === 1 ? 'track play' : 'track plays';

  return (
    <TouchableOpacity
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={[
        name,
        ...accessoryLabels,
        artists,
        ...facts.map((fact) => fact.spoken ?? fact.label),
        trackPlays30d !== undefined
          ? `${trackPlays30d.toLocaleString()} ${playsUnit} in 30 days`
          : undefined,
      ]
        .filter(Boolean)
        .join(', ')}
      className={tw('min-h-[56px] flex-row items-center px-4 py-3', {
        'opacity-40': props.disabled,
      })}
      {...props}
    >
      <View className="min-w-0 flex-1">
        <View className="flex-row items-center" style={{ gap: 6 }}>
          <RelistenText className="shrink text-lg font-semibold" numberOfLines={2}>
            {name}
          </RelistenText>
          {accessory}
        </View>
        {artists ? (
          <RelistenText className="pt-0.5 text-sm text-gray-200" numberOfLines={1}>
            {artists}
          </RelistenText>
        ) : null}
        {facts.length > 0 && (
          <View className="flex-row flex-wrap pt-1.5" style={{ columnGap: 12, rowGap: 2 }}>
            {facts.map((fact) => (
              <View key={fact.label} className="flex-row items-center">
                <MaterialCommunityIcons
                  name={fact.icon}
                  size={13}
                  color={fact.accent ? RelistenBlue[400] : colors.gray['400']}
                />
                <RelistenText
                  className={tw(
                    'pl-1 text-xs',
                    fact.accent ? 'text-relisten-blue-400' : 'text-gray-400'
                  )}
                >
                  {fact.label}
                </RelistenText>
              </View>
            ))}
          </View>
        )}
      </View>
      {trackPlays30d !== undefined && (
        <View className="ml-3 items-center" style={{ width: 64 }}>
          <RelistenText className="text-xl font-bold text-relisten-blue-400">
            {trackPlays30d.toLocaleString()}
          </RelistenText>
          <RelistenText className="text-center text-xs text-gray-400">{playsUnit}</RelistenText>
          <RelistenText className="text-center text-xs text-gray-400">30 days</RelistenText>
        </View>
      )}
      <RelistenText className="ml-2 text-lg text-gray-400">›</RelistenText>
    </TouchableOpacity>
  );
});

PlaylistRowLayout.displayName = 'PlaylistRowLayout';
