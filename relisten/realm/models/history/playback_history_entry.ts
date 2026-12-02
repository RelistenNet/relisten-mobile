import Realm from 'realm';
import type { SourceTrack } from '@/relisten/realm/models/source_track';
import { Artist } from '@/relisten/realm/models/artist';
import { Show } from '@/relisten/realm/models/show';
import { Source } from '@/relisten/realm/models/source';
import dayjs from 'dayjs';
import type { PlaybackRoute } from '@/relisten/history/playback_route';

export enum PlaybackFlags {
  None = 0,
  Online = 1 << 0,
  Offline = 1 << 1,
  NetworkAvailable = 1 << 2,
  NetworkUnavailable = 1 << 3,
  // TODO: add info on CarPlay, Casting, etc
}

/**
 * One play that crossed the listening threshold, recorded here or downloaded
 * from the account (`fromAccount`).
 *
 * A row recorded here is bound when it is created to where it reports: the
 * account signed in at that moment (`destinationUserId`, with a `play_` ID the
 * account deduplicates by), or no account, which reports anonymously to
 * `/live/play`. A send never changes destination, so a retry goes where the
 * first attempt went. `publishedAt` is set once that destination has the play.
 *
 * A signed-out row also names the account it belongs to (`intendedOwnerUserId`).
 * After `/live/play` acknowledges it, the reporter claims it for that account:
 * it gets `destinationUserId` and a `play_` ID, keeps `publishedAt`, and uploads
 * once more as `anonymous_import` until `importedAt` is set. See
 * `docs/plans/active/2026-12-02-play-history-sync.md`.
 */
/** How an account received the play. Unset means `live`. */
export type PlayUploadOrigin = 'live' | 'anonymous_import';

export class PlaybackHistoryEntry extends Realm.Object<PlaybackHistoryEntry> {
  static schema: Realm.ObjectSchema = {
    name: 'PlaybackHistoryEntry',
    primaryKey: 'uuid',
    properties: {
      uuid: 'string',
      playbackFlags: 'int',
      publishedAt: { type: 'date', optional: true, indexed: true },
      destinationUserId: { type: 'string', optional: true, indexed: true },
      playId: { type: 'string', optional: true, indexed: true },
      // Signed-out history: the account it belongs to, and its import to that account.
      intendedOwnerUserId: { type: 'string', optional: true, indexed: true },
      uploadOrigin: 'string?',
      importedAt: { type: 'date', optional: true, indexed: true },
      importBlocked: { type: 'bool', default: false },
      // Downloaded from the account rather than recorded on this device.
      fromAccount: { type: 'bool', default: false },
      // A `PlaybackRoute`: where the play was heard when it qualified. Unset for
      // plays recorded before schema 30, and for other devices' non-Sonos plays.
      routeAtQualification: 'string?',
      // Seconds actually heard, measured as the player runs (`ListeningMeter`).
      // Null means not measured, never "the whole track".
      listenedSeconds: 'double?',
      // Where the play came from, when it was queued from a playlist.
      playlistId: 'string?',
      playlistEntryId: 'string?',
      // The catalog's duration for the track when it was played.
      catalogDurationMs: 'int?',

      createdAt: 'date',
      playbackStartedAt: 'date',

      sourceTrack: 'SourceTrack',
      artist: 'Artist',
      show: 'Show',
      source: 'Source',
    },
  };

  uuid!: string;
  playbackFlags!: number;
  publishedAt?: Date;
  destinationUserId?: string;
  playId?: string;
  intendedOwnerUserId?: string;
  uploadOrigin?: PlayUploadOrigin;
  importedAt?: Date;
  importBlocked!: boolean;
  fromAccount!: boolean;
  routeAtQualification?: PlaybackRoute;
  listenedSeconds?: number;
  playlistId?: string;
  playlistEntryId?: string;
  catalogDurationMs?: number;

  createdAt!: Date;
  playbackStartedAt!: Date;

  private _humanizedPlaybackStartedAt?: string;
  humanizedPlaybackStartedAt() {
    if (!this._humanizedPlaybackStartedAt) {
      this._humanizedPlaybackStartedAt = dayjs(this.playbackStartedAt).format('LT');
    }

    return this._humanizedPlaybackStartedAt;
  }

  sourceTrack!: SourceTrack;
  artist!: Artist;
  show!: Show;
  source!: Source;
}
