import Realm from 'realm';

/**
 * What the catalog resolver last said about a track Rewind needed song and
 * venue data for, so a track that's gone upstream isn't requested on every
 * open. Rewind step 2 retries `unavailable` after 30 days and `failed` on the
 * next open. Added in schema 30 with the history fields, so Rewind's schema
 * ships in one bump.
 */
export class RewindTrackOutcome extends Realm.Object<RewindTrackOutcome> {
  static schema: Realm.ObjectSchema = {
    name: 'RewindTrackOutcome',
    primaryKey: 'trackUuid',
    properties: {
      trackUuid: 'string',
      // 'resolved', 'unavailable' or 'failed'.
      outcome: 'string',
      checkedAt: 'date',
    },
  };

  trackUuid!: string;
  outcome!: 'resolved' | 'unavailable' | 'failed';
  checkedAt!: Date;
}
