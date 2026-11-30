import type Realm from 'realm';
import { SourceTrackOfflineInfoStatus } from './models/source_track_offline_info';
import { SourceTrack } from './models/source_track';
import type { RelistenObject } from './relisten_object';

export const checkIfOfflineSourceTrackExists = (items: Realm.List<SourceTrack>) => {
  return (
    items.filtered('offlineInfo.status == $0 LIMIT(1)', SourceTrackOfflineInfoStatus.Succeeded)
      .length >= 1
  );
};

export interface UserFilters {
  isPlayableOffline?: boolean | null;
}

export function filterForUser<T extends RelistenObject>(
  query: Realm.Results<T>,
  { isPlayableOffline = true }: UserFilters
): Realm.Results<T> {
  if (isPlayableOffline === null) {
    return query;
  }

  return query.filtered(
    `SUBQUERY(sourceTracks, $item, $item.offlineInfo.status == ${SourceTrackOfflineInfoStatus.Succeeded}).@count ${isPlayableOffline ? '>' : '='} 0`
  );
}
