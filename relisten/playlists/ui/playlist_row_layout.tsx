import { RelistenText } from '@/relisten/components/relisten_text';
import { humanDuration } from '@/relisten/playlists/playlist_format';
import { tw } from '@/relisten/util/tw';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import React, { type ComponentProps, type ReactNode } from 'react';
import { TouchableOpacity, type TouchableOpacityProps, View } from 'react-native';
import colors from 'tailwindcss/colors';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

/** One labeled fact on a playlist row's second line: an icon and a short value. */
export interface PlaylistFact {
  icon: IconName;
  label: string;
  /** What VoiceOver reads when the icon carries meaning, such as "by alice". */
  spoken?: string;
}

type TouchableOpacityRef = React.ElementRef<typeof TouchableOpacity>;

const GRAY = colors.gray['400'];

/**
 * A playlist in a list, laid out by kind of information instead of one
 * subtitle string. Left: the name, then who made it and who follows it, then
 * the artists in it. Right: track plays over the last 30 days and the total
 * length. Own and public playlists share it so the lists read the same, and it
 * keeps ListRow's frame (height, padding, ›) so the two line up.
 */
export const PlaylistRowLayout = React.forwardRef<
  TouchableOpacityRef,
  TouchableOpacityProps & {
    name: string;
    /** Author, followers, or that the playlist is unavailable. */
    facts: ReadonlyArray<PlaylistFact>;
    artists?: string;
    /** Shown after the name, such as the favorite heart or the downloaded mark. */
    accessory?: ReactNode;
    /** What VoiceOver reads for the accessory, such as "Favorite" or "Downloaded". */
    accessoryLabels?: ReadonlyArray<string>;
    trackPlays30d?: number;
    /** Omitted, or 0, until the playlist's tracks have loaded. */
    durationSeconds?: number;
  }
>(
  (
    {
      name,
      facts,
      artists,
      accessory,
      accessoryLabels = [],
      trackPlays30d,
      durationSeconds,
      ...props
    },
    ref
  ) => {
    const duration = durationSeconds ? humanDuration(durationSeconds) : undefined;
    const spokenPlays =
      trackPlays30d !== undefined
        ? `${trackPlays30d.toLocaleString()} track ${trackPlays30d === 1 ? 'play' : 'plays'} in 30 days`
        : undefined;

    return (
      <TouchableOpacity
        ref={ref}
        accessibilityRole="button"
        accessibilityLabel={[
          name,
          ...accessoryLabels,
          ...facts.map((fact) => fact.spoken ?? fact.label),
          artists,
          spokenPlays,
          duration,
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
          {facts.length > 0 && (
            <View className="flex-row flex-wrap pt-0.5" style={{ columnGap: 12, rowGap: 2 }}>
              {facts.map((fact) => (
                <View key={fact.label} className="flex-row items-center">
                  <MaterialCommunityIcons name={fact.icon} size={13} color={GRAY} />
                  <RelistenText className="pl-1 text-sm text-gray-400">{fact.label}</RelistenText>
                </View>
              ))}
            </View>
          )}
          {artists ? (
            <RelistenText className="pt-0.5 text-sm text-gray-200" numberOfLines={1}>
              {artists}
            </RelistenText>
          ) : null}
        </View>
        {(trackPlays30d !== undefined || duration) && (
          <View className="ml-3 items-end" style={{ gap: 2 }}>
            {trackPlays30d !== undefined && (
              <View className="flex-row items-center">
                <MaterialCommunityIcons name="play" size={13} color="white" />
                <RelistenText className="pl-0.5 text-sm font-semibold">
                  {trackPlays30d.toLocaleString()}
                </RelistenText>
              </View>
            )}
            {duration && <RelistenText className="text-xs text-gray-400">{duration}</RelistenText>}
          </View>
        )}
        <RelistenText className="ml-2 text-lg text-gray-400">›</RelistenText>
      </TouchableOpacity>
    );
  }
);

PlaylistRowLayout.displayName = 'PlaylistRowLayout';
