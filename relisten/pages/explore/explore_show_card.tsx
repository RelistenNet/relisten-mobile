import { RelistenText } from '@/relisten/components/relisten_text';
import {
  ShowCardContainer,
  ShowCardContents,
  ShowCardTitle,
} from '@/relisten/components/show_card';
import { Artist } from '@/relisten/realm/models/artist';
import { ShowLink } from '@/relisten/util/push_show';
import { tw } from '@/relisten/util/tw';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, View } from 'react-native';

/**
 * A show card for shows that come straight from an API response rather than
 * Realm, built from the same pieces as ShowCard so the trays match. It opens
 * the given source, scrolled to `focusTrackUuid` when set.
 */
export function ExploreShowCard({
  artist,
  showUuid,
  sourceUuid,
  focusTrackUuid,
  displayDate,
  showArtist = true,
  venueName,
  venueLocation,
  nowPlaying,
  chips,
}: {
  artist: Artist;
  showUuid: string;
  sourceUuid?: string;
  focusTrackUuid?: string;
  displayDate: string;
  showArtist?: boolean;
  venueName?: string;
  venueLocation?: string;
  /** The track people are on, shown under the venue. */
  nowPlaying?: string;
  chips: ReactNode;
}) {
  return (
    <ShowCardContainer>
      <ShowLink show={{ artist, showUuid, sourceUuid, focusTrackUuid }} asChild>
        <Pressable
          style={({ pressed }) => (pressed ? { transform: [{ scale: 0.975 }] } : undefined)}
        >
          {({ pressed }) => (
            <ShowCardContents
              className={pressed ? 'border-white/20 bg-slate-600/90 opacity-90' : undefined}
              title={<ShowCardTitle>{displayDate}</ShowCardTitle>}
              subtitle={showArtist ? artist.name : undefined}
              details={[venueName, venueLocation].filter((line): line is string => !!line)}
              footer={<ExploreShowCardFooter nowPlaying={nowPlaying} chips={chips} />}
            />
          )}
        </Pressable>
      </ShowLink>
    </ShowCardContainer>
  );
}

/**
 * The track people are on and the card's chips. Loaders pass it sample values
 * so they take the loaded card's height.
 */
export function ExploreShowCardFooter({
  nowPlaying,
  chips,
}: {
  nowPlaying?: string;
  chips: ReactNode;
}) {
  return (
    <>
      {nowPlaying && (
        <View className="flex-row items-center pt-1">
          <MaterialCommunityIcons name="play" size={13} color="white" />
          <RelistenText
            className="flex-1 pl-0.5 text-xs text-white"
            numberOfLines={1}
            accessibilityLabel={`Listening to ${nowPlaying}`}
          >
            {nowPlaying}
          </RelistenText>
        </View>
      )}
      <View className="flex-row flex-wrap items-center pt-1.5" style={{ gap: 4 }}>
        {chips}
      </View>
    </>
  );
}

/** A chip on an Explore card. `live` marks a listener count. */
export function ExploreChip({
  children,
  tone = 'plain',
  icon,
  accessibilityLabel,
}: {
  children: ReactNode;
  tone?: 'plain' | 'live';
  icon?: ComponentProps<typeof MaterialCommunityIcons>['name'];
  /** What VoiceOver reads when the icon carries meaning. */
  accessibilityLabel?: string;
}) {
  return (
    // ShowCardMetaChip's own background wins over an override here, so the
    // chip picks its background by tone instead.
    <View
      className={tw('flex-row items-center rounded-full px-1.5 py-0.5', {
        'bg-black/20': tone === 'plain',
        'bg-relisten-blue-700': tone === 'live',
      })}
      style={{ gap: 2 }}
      accessible={accessibilityLabel !== undefined}
      accessibilityLabel={accessibilityLabel}
    >
      {icon && <MaterialCommunityIcons name={icon} size={11} color="white" />}
      <RelistenText
        numberOfLines={1}
        className={tw('text-xs text-gray-100', { 'font-semibold': tone !== 'plain' })}
      >
        {children}
      </RelistenText>
    </View>
  );
}
