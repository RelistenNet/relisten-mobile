import type { Href } from 'expo-router';
import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import type { ShowSummaryResource } from '@/relisten/api/catalog/resources';
import type { Show } from '@/relisten/realm/models/show';
import type { RelistenTabGroupSegment } from './routes';

export function catalogShowTarget(show: ShowSummaryResource) {
  return {
    showUuid: decodeUuidCatalogId(show.id, 'show'),
    sourceCount: show.source_count,
  };
}

/** A show opened without a specific recording or download preference. */
export function defaultShowHref(
  tab: RelistenTabGroupSegment,
  {
    artistUuid,
    showUuid,
    sourceCount,
    autoSelect,
  }: {
    artistUuid: string;
    showUuid: string;
    sourceCount?: number;
    autoSelect: boolean;
  }
): Href {
  // The source page resolves 'initial' when the show loads, even if the count has changed.
  if (sourceCount === 1 || autoSelect) {
    return {
      pathname: `/relisten/tabs/${tab}/[artistUuid]/show/[showUuid]/source/[sourceUuid]/`,
      params: { artistUuid, showUuid, sourceUuid: 'initial' },
    };
  }

  return pickerHref(tab, artistUuid, showUuid);
}

function pickerHref(
  tab: RelistenTabGroupSegment,
  artistUuid: string,
  showUuid: string,
  sourceUuid?: string
): Href {
  return {
    pathname: `/relisten/tabs/${tab}/[artistUuid]/show/[showUuid]/sources/`,
    params: { artistUuid, showUuid, sourceUuid },
  };
}

/** An explicit request to see alternatives, even with automatic selection on. */
export function otherRecordingsHref(tab: RelistenTabGroupSegment, show: Show) {
  return defaultShowHref(tab, {
    artistUuid: show.artistUuid,
    showUuid: show.uuid,
    sourceCount: show.sourceCount,
    autoSelect: false,
  });
}

export function switchSourceHref(tab: RelistenTabGroupSegment, show: Show, sourceUuid: string) {
  return show.sourceCount > 1 ? pickerHref(tab, show.artistUuid, show.uuid, sourceUuid) : undefined;
}
