/// <reference types="node" />
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Realm from 'realm';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migratePlayHistoryOwners } from './play_history_owner_migration';

const userA = 'user_01890a5dac96774bbcceb302099a8051';

const deviceState: Realm.ObjectSchema = {
  name: 'PlaylistDeviceState',
  primaryKey: 'id',
  properties: { id: 'string', lastSignedInUserId: 'string?' },
};

const historyV29: Realm.ObjectSchema = {
  name: 'PlaybackHistoryEntry',
  primaryKey: 'uuid',
  properties: { uuid: 'string', destinationUserId: 'string?', publishedAt: 'date?' },
};

const historyV30: Realm.ObjectSchema = {
  ...historyV29,
  properties: {
    ...historyV29.properties,
    intendedOwnerUserId: 'string?',
    importBlocked: { type: 'bool', default: false },
    fromAccount: { type: 'bool', default: false },
  },
};

describe('schema 30 play history owners', () => {
  let directory: string;
  let path: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'relisten-history-owner-'));
    path = join(directory, 'history.realm');
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  const upgrade = async (lastSignedInUserId: string | undefined) => {
    const old = await Realm.open({ path, schemaVersion: 29, schema: [deviceState, historyV29] });
    old.write(() => {
      old.create('PlaylistDeviceState', { id: 'device', lastSignedInUserId });
      old.create('PlaybackHistoryEntry', { uuid: 'signed-out', publishedAt: new Date() });
      old.create('PlaybackHistoryEntry', { uuid: 'signed-in', destinationUserId: userA });
    });
    old.close();

    return Realm.open({
      path,
      schemaVersion: 30,
      schema: [deviceState, historyV30],
      onMigration: migratePlayHistoryOwners,
    });
  };

  const row = (realm: Realm, uuid: string) =>
    realm.objectForPrimaryKey<Record<string, unknown>>('PlaybackHistoryEntry', uuid)!;

  it('gives signed-out plays to the account last signed in on the device', async () => {
    const realm = await upgrade(userA);

    expect(row(realm, 'signed-out')).toMatchObject({
      intendedOwnerUserId: userA,
      importBlocked: false,
      fromAccount: false,
    });
    expect(row(realm, 'signed-in').intendedOwnerUserId).toBeNull();
    realm.close();
  });

  it('leaves them unowned on a device that never signed in', async () => {
    const realm = await upgrade(undefined);

    expect(row(realm, 'signed-out').intendedOwnerUserId).toBeNull();
    realm.close();
  });
});
