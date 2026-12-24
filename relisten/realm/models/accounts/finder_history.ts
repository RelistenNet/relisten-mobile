import Realm from 'realm';

// One bounded list per listener and artist. Only Finder interprets the query JSON.
export class FinderHistory extends Realm.Object<FinderHistory> {
  id!: string;
  scopeId!: string;
  searches!: string;

  static schema: Realm.ObjectSchema = {
    name: 'FinderHistory',
    primaryKey: 'id',
    properties: { id: 'string', scopeId: 'string', searches: 'string' },
  };
}
