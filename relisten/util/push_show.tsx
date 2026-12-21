import type { OfflinePreference } from '@/relisten/realm/models/source_selection';
import { Href, Link, LinkProps, Redirect, useRouter } from 'expo-router';
import { useUserSettings } from '@/relisten/realm/models/user_settings_repo';
import { RelistenTabGroupSegment, useGroupSegment } from '@/relisten/util/routes';
import { AutoselectPrimarySource, UserSettings } from '@/relisten/realm/models/user_settings';
import { NavigationOptions } from 'expo-router/build/global-state/routing';
import { Artist } from '@/relisten/realm/models/artist';
import { DOWNLOADED_ONLY_PARAM } from '@/relisten/util/netinfo';
import { createContext, useContext } from 'react';

export interface PushShowOptions {
  artist: Artist;
  showUuid: string;
  sourceUuid?: string;
  playTrackUuid?: string;
  startSeconds?: number;
  /** Scrolls to and highlights this track without playing it. Needs `sourceUuid`. */
  focusTrackUuid?: string;

  overrideGroupSegment?: RelistenTabGroupSegment;

  /**
   * Opens the show's downloaded recording with only its downloaded tracks
   * playable, even online. Skips the recordings list, since Downloaded mode
   * means the recording on this device.
   */
  downloadedOnly?: boolean;
  /** Pick an offline recording without changing which tracks can play. */
  preferOffline?: OfflinePreference;
}

/**
 * True inside My Library's Downloaded mode, so the shows and playlists listed
 * there open downloaded-only without each list passing it down.
 */
export const DownloadedOnlyLinksContext = createContext(false);

function showHref(
  userSettings: UserSettings,
  groupSegment: RelistenTabGroupSegment,
  hasMultipleSources: boolean,
  {
    artist,
    showUuid,
    sourceUuid,
    playTrackUuid,
    startSeconds,
    focusTrackUuid,
    overrideGroupSegment,
    downloadedOnly,
    preferOffline,
  }: PushShowOptions
): Href {
  const effectiveGroupSegement = overrideGroupSegment ?? groupSegment;

  if (downloadedOnly || preferOffline) {
    return {
      pathname: `/relisten/tabs/${effectiveGroupSegement}/[artistUuid]/show/[showUuid]/source/[sourceUuid]/`,
      params: {
        artistUuid: artist.uuid,
        showUuid,
        sourceUuid: sourceUuid ?? 'initial',
        preferOffline,
        [DOWNLOADED_ONLY_PARAM]: downloadedOnly ? '1' : undefined,
      },
    };
  }

  // if a specific source is specified, go right to it
  if (sourceUuid && sourceUuid !== 'initial') {
    return {
      pathname: `/relisten/tabs/${effectiveGroupSegement}/[artistUuid]/show/[showUuid]/source/[sourceUuid]/`,
      params: {
        artistUuid: artist.uuid,
        showUuid,
        sourceUuid,
        playTrackUuid,
        startSeconds,
        focusTrackUuid,
      },
    };
  }

  if (
    !hasMultipleSources ||
    userSettings.autoselectPrimarySourceWithDefault() === AutoselectPrimarySource.Always
  ) {
    return {
      pathname: `/relisten/tabs/${effectiveGroupSegement}/[artistUuid]/show/[showUuid]/source/[sourceUuid]/`,
      params: {
        artistUuid: artist.uuid,
        showUuid,
        sourceUuid: 'initial',
      },
    };
  } else {
    return {
      pathname: `/relisten/tabs/${effectiveGroupSegement}/[artistUuid]/show/[showUuid]/sources/`,
      params: {
        artistUuid: artist.uuid,
        showUuid,
      },
    };
  }
}

export function ShowLink({ show, ...props }: { show: PushShowOptions } & Omit<LinkProps, 'href'>) {
  const userSettings = useUserSettings();
  const groupSegment = useGroupSegment();
  const downloadedOnly = useContext(DownloadedOnlyLinksContext);

  return (
    <Link
      href={showHref(userSettings, groupSegment, show.artist.features().multiple_sources, {
        downloadedOnly,
        ...show,
      })}
      {...props}
    />
  );
}

export function ShowRedirect({
  show,
  ...props
}: { show: PushShowOptions } & Omit<LinkProps, 'href'>) {
  const userSettings = useUserSettings();
  const groupSegment = useGroupSegment();

  return (
    <Redirect
      href={showHref(userSettings, groupSegment, show.artist.features().multiple_sources, show)}
      {...props}
    />
  );
}

export function usePushShowRespectingUserSettings() {
  const router = useRouter();
  const userSettings = useUserSettings();
  const groupSegment = useGroupSegment();

  return {
    pushShow(pushShowOptions: PushShowOptions, options?: NavigationOptions) {
      const href = showHref(
        userSettings,
        groupSegment,
        pushShowOptions.artist.features().multiple_sources,
        pushShowOptions
      );

      router.push(href, options);
    },
  };
}
