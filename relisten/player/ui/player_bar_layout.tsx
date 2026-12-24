import { useRelistenPlayerPlaybackState } from '@/relisten/player/relisten_player_hooks';
import { useRelistenPlayerQueueOrderedTracks } from '@/relisten/player/relisten_player_queue_hooks';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import { useSonosJoinLabel } from '@/relisten/sonos/use_sonos_join_label';
import { useIsWideLayout } from '@/relisten/util/wide_layout';
import { usePlayerRailOpen } from './player_rail_state';
import React, { PropsWithChildren, useContext, useState } from 'react';
import {
  Platform,
  StyleSheet,
  type Insets,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useCompatibleNativeTabsBottomInset } from './native_tabs_inset';

export type PlayerBarPlacementBackend = 'nativeTabsAccessory' | 'overlay';

export interface RelistenPlayerBottomBarContextProps {
  sonosJoinLabel?: string;
  bottomTabBarHeight?: number;
  playerBottomBarHeight: number;
  setBottomTabBarHeight: (num: number) => void;
  setPlayerBottomBarHeight: (num: number) => void;
}

export const DEFAULT_PLAYER_BOTTOM_BAR_VISUAL_HEIGHT = 64;

export const RelistenPlayerBottomBarContext = React.createContext<
  RelistenPlayerBottomBarContextProps | undefined
>(undefined);

export const RelistenPlayerBottomBarProvider = ({ children }: PropsWithChildren<object>) => {
  const sonosJoinLabel = useSonosJoinLabel();
  const [bottomTabBarHeight, setBottomTabBarHeight] = useState<number | undefined>(undefined);
  const [playerBottomBarHeight, setPlayerBottomBarHeight] = useState(
    DEFAULT_PLAYER_BOTTOM_BAR_VISUAL_HEIGHT
  );

  return (
    <RelistenPlayerBottomBarContext.Provider
      value={{
        sonosJoinLabel,
        bottomTabBarHeight,
        playerBottomBarHeight,
        setBottomTabBarHeight,
        setPlayerBottomBarHeight,
      }}
    >
      {children}
    </RelistenPlayerBottomBarContext.Provider>
  );
};

export const useRelistenPlayerBottomBarContext = () => {
  const context = useContext(RelistenPlayerBottomBarContext);

  if (context === undefined) {
    throw new Error(
      'useRelistenPlayerBottomBarContext must be used within a RelistenPlayerBottomBarProvider'
    );
  }

  return context;
};

/** Whether the player has anything to show, wherever it is drawn. */
export const useHasPlayerContent = () => {
  const playbackState = useRelistenPlayerPlaybackState();
  const tracks = useRelistenPlayerQueueOrderedTracks();

  return playbackState !== undefined && tracks.length > 0;
};

/**
 * A wide window shows the player in a rail to the right of the tabs. While
 * the rail is open, the mini player, the full-screen overlay it opens, and
 * the space screens reserve for it all step aside. Hiding the rail brings the
 * mini player back.
 */
export const useIsPlayerRailVisible = () => {
  const hasContent = useHasPlayerContent();
  const isWide = useIsWideLayout();
  const railOpen = usePlayerRailOpen();

  return hasContent && isWide && railOpen;
};

export const useIsMiniPlayerVisible = () => {
  const hasContent = useHasPlayerContent();
  const isRailVisible = useIsPlayerRailVisible();

  return hasContent && !isRailVisible;
};

/** The Join button reserves the same space but has no player to expand. */
export const useIsPlayerBottomBarVisible = () => {
  const miniPlayer = useIsMiniPlayerVisible();
  const { sonosJoinLabel } = useRelistenPlayerBottomBarContext();
  return miniPlayer || !!sonosJoinLabel;
};

export const usePlayerBarVisualHeight = () => {
  const { playerBottomBarHeight } = useRelistenPlayerBottomBarContext();
  const isVisible = useIsPlayerBottomBarVisible();

  return isVisible ? playerBottomBarHeight : 0;
};

const usePlayerBottomObstructionInsets = () => {
  const visualHeight = usePlayerBarVisualHeight();
  const placementBackend = usePlayerBarPlacementBackend();

  if (placementBackend === 'nativeTabsAccessory' || visualHeight <= 0) {
    return {
      contentBottomPadding: 0,
      scrollIndicatorBottomInset: 0,
    };
  }

  return {
    // Native inset adjustment owns safe-area/tab geometry. Overlay mode only
    // needs to reserve the custom player frame that native tabs cannot see.
    contentBottomPadding: visualHeight,
    scrollIndicatorBottomInset: visualHeight,
  };
};

const getNumericBottomPadding = (contentContainerStyle?: StyleProp<ViewStyle>) => {
  const flattenedStyle = StyleSheet.flatten(contentContainerStyle);
  const bottomPadding =
    flattenedStyle?.paddingBottom ?? flattenedStyle?.paddingVertical ?? flattenedStyle?.padding;

  return typeof bottomPadding === 'number' ? bottomPadding : 0;
};

const withAdditionalBottomPadding = (
  contentContainerStyle: StyleProp<ViewStyle> | undefined,
  bottomInset: number
) => {
  const paddingBottom = getNumericBottomPadding(contentContainerStyle) + bottomInset;

  return [contentContainerStyle, { paddingBottom }];
};

export interface PlayerBottomScrollViewProps {
  contentInsetAdjustmentBehavior?: ScrollViewProps['contentInsetAdjustmentBehavior'];
  contentContainerStyle?: StyleProp<ViewStyle>;
  scrollIndicatorInsets?: Insets;
}

export const usePlayerBottomScrollViewProps = ({
  contentInsetAdjustmentBehavior = 'automatic',
  contentContainerStyle,
  scrollIndicatorInsets,
}: PlayerBottomScrollViewProps = {}) => {
  const { contentBottomPadding, scrollIndicatorBottomInset } = usePlayerBottomObstructionInsets();

  if (contentBottomPadding <= 0 && scrollIndicatorBottomInset <= 0) {
    return {
      contentInsetAdjustmentBehavior,
      contentContainerStyle,
      scrollIndicatorInsets,
    };
  }

  return {
    contentInsetAdjustmentBehavior,
    contentContainerStyle:
      contentBottomPadding > 0
        ? withAdditionalBottomPadding(contentContainerStyle, contentBottomPadding)
        : contentContainerStyle,
    scrollIndicatorInsets: {
      ...scrollIndicatorInsets,
      bottom: Math.max(scrollIndicatorInsets?.bottom ?? 0, scrollIndicatorBottomInset),
    },
  };
};

export const getPlatformVersionNumber = (platformVersion: typeof Platform.Version) => {
  if (typeof platformVersion === 'number') {
    return platformVersion;
  }

  return Number.parseInt(platformVersion, 10);
};

const getPlayerBarPlacementBackendOverride = (): PlayerBarPlacementBackend | undefined => {
  if (!__DEV__) {
    return undefined;
  }

  const override = process.env.EXPO_PUBLIC_PLAYER_BAR_PLACEMENT_BACKEND;

  if (override === 'nativeTabsAccessory' || override === 'overlay') {
    return override;
  }

  return undefined;
};

export const resolvePlayerBarPlacementBackend = ({
  platformOs,
  platformVersion,
  placementBackendOverride,
}: {
  platformOs: typeof Platform.OS;
  platformVersion: typeof Platform.Version;
  placementBackendOverride?: PlayerBarPlacementBackend;
}): PlayerBarPlacementBackend => {
  if (placementBackendOverride) {
    return placementBackendOverride;
  }

  if (platformOs === 'ios' && getPlatformVersionNumber(platformVersion) >= 26) {
    return 'nativeTabsAccessory';
  }

  return 'overlay';
};

export const usePlayerBarPlacementBackend = (): PlayerBarPlacementBackend => {
  const placementBackendOverride = getPlayerBarPlacementBackendOverride();
  const shouldMakeNetworkRequests = useShouldMakeNetworkRequests();

  // NativeTabs.BottomAccessory does not expose a reliable JS height control for the
  // stacked offline banner + mini-player layout, so offline falls back to overlay.
  if (!placementBackendOverride && !shouldMakeNetworkRequests) {
    return 'overlay';
  }

  return resolvePlayerBarPlacementBackend({
    placementBackendOverride,
    platformOs: Platform.OS,
    platformVersion: Platform.Version,
  });
};

export const usePlayerBarPlacementOffset = () => {
  const { bottomTabBarHeight } = useRelistenPlayerBottomBarContext();

  return useCompatibleNativeTabsBottomInset({
    measuredAndroidBottomInset: bottomTabBarHeight,
  });
};
