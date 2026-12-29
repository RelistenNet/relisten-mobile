import Realm from 'realm';
import type { CollectionSummary } from '@/relisten/api/catalog/resources';

/** Keep saved rows identifiable offline. Membership always comes from the active account. */
export class CachedCollection extends Realm.Object<CachedCollection> implements CollectionSummary {
  static schema: Realm.ObjectSchema = {
    name: 'CachedCollection',
    primaryKey: 'id',
    properties: { id: 'string', name: 'string', show_count: 'int', artist_count: 'int' },
  };

  id!: CollectionSummary['id'];
  name!: string;
  show_count!: number;
  artist_count!: number;
}
