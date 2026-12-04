import Realm from 'realm';

/** Schema 31 records which artists the artist list returned. */
const ARTIST_BROWSE_LIST_SCHEMA_VERSION = 31;

/**
 * Until schema 31, an artist missing from the latest artist list was marked
 * deleted, so every stored artist that isn't deleted was in that list. Start
 * them in the browse list, so an upgraded device shows the same artists until
 * its next list refresh.
 */
export function migrateArtistBrowseList(oldRealm: Realm, newRealm: Realm) {
  if (oldRealm.schemaVersion >= ARTIST_BROWSE_LIST_SCHEMA_VERSION) {
    return;
  }

  for (const artist of newRealm
    .objects<{ inBrowseList: boolean }>('Artist')
    .filtered('deletedAt == nil')) {
    artist.inBrowseList = true;
  }
}
