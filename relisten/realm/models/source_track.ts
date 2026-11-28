import Realm from 'realm';
import { Platform } from 'react-native';

import { SourceTrackOfflineInfo } from '@/relisten/realm/models/source_track_offline_info';
import { RelistenObjectRequiredProperties } from '../relisten_object';
import { Artist } from './artist';
import { Show } from './show';
import { Source } from './source';
import { Year } from './year';
import { trackDuration } from '@/relisten/util/duration';
import { Paths } from 'expo-file-system';
import { sharedStatsigClient } from '@/relisten/events';
import { LegacyFavoriteMirror } from '@/relisten/realm/legacy_favorite_mirror';
import type { TrackNormalization } from '@/relisten/realm/models/catalog';
import type { RelistenAudioCodec } from '@/modules/relisten-audio-player';

function isM4AUrl(url: string | undefined) {
  return url?.split(/[?#]/, 1)[0].toLowerCase().endsWith('.m4a') ?? false;
}

export const OFFLINE_DIRECTORY = Paths.join(Paths.document, 'offline');

export const OFFLINE_DIRECTORY_LEGACY = Paths.join(Paths.document, 'offline-mp3s');
export const OFFLINE_DIRECTORY_LEGACY_CACHE = Paths.join(Paths.document, 'RelistenCache');
export const OFFLINE_DIRECTORY_LEGACY_API_CACHE = Paths.join(Paths.document, 'RelistenApiCache');
export const OFFLINE_DIRECTORY_LEGACY_LOGS = Paths.join(Paths.document, 'Logs');

export const OFFLINE_DIRECTORIES_LEGACY = [
  OFFLINE_DIRECTORY_LEGACY,
  OFFLINE_DIRECTORY_LEGACY_API_CACHE,
  OFFLINE_DIRECTORY_LEGACY_CACHE,
  OFFLINE_DIRECTORY_LEGACY_LOGS,
];

export interface SourceTrackRequiredProperties extends RelistenObjectRequiredProperties {
  uuid: string;
  createdAt: Date;
  updatedAt: Date;

  sourceUuid: string;
  sourceSetUuid: string;
  artistUuid: string;
  showUuid: string;

  trackPosition: number;
  duration?: number;
  title: string;
  slug: string;
  mp3Url?: string;
  mp3Md5?: string;
  flacUrl?: string;
  flacMd5?: string;
}

export class SourceTrack
  extends Realm.Object<SourceTrack, keyof SourceTrackRequiredProperties>
  implements SourceTrackRequiredProperties, LegacyFavoriteMirror
{
  static schema: Realm.ObjectSchema = {
    name: 'SourceTrack',
    primaryKey: 'uuid',
    properties: {
      uuid: 'string',
      createdAt: 'date',
      updatedAt: 'date',
      deletedAt: { type: 'date', optional: true, indexed: true },
      artistUuid: { type: 'string', indexed: true },
      sourceUuid: { type: 'string', indexed: true },
      sourceSetUuid: { type: 'string', indexed: true },
      showUuid: { type: 'string', indexed: true },

      trackPosition: 'int',
      duration: 'double?',
      title: 'string',
      slug: 'string',
      mp3Url: 'string?',
      mp3Md5: 'string?',
      flacUrl: 'string?',
      flacMd5: 'string?',

      // Deprecated compatibility mirror. Canonical membership is in UserFavorite.
      isFavorite: { type: 'bool', default: false },

      offlineInfo: 'SourceTrackOfflineInfo',

      artist: 'Artist?',
      year: 'Year?',
      show: 'Show?',
      source: 'Source?',
      normalization: 'TrackNormalization?',
    },
  };

  uuid!: string;
  createdAt!: Date;
  updatedAt!: Date;
  deletedAt?: Date;

  sourceUuid!: string;
  sourceSetUuid!: string;
  artistUuid!: string;
  showUuid!: string;
  trackPosition!: number;
  duration?: number;
  title!: string;
  slug!: string;
  mp3Url?: string;
  mp3Md5?: string;
  flacUrl?: string;
  flacMd5?: string;

  /** @deprecated Use `useFavorite` or `LibraryIndex` for active-account membership. */
  isFavorite!: boolean;

  offlineInfo?: SourceTrackOfflineInfo;
  artist!: Artist;
  year?: Year;
  show!: Show;
  source!: Source;
  normalization?: TrackNormalization;

  streamingUrl(): string | undefined {
    // Prefer the existing playable source URL and keep the FLAC-only fallback.
    let url = this.mp3Url || this.flacUrl;
    if (!url) {
      return undefined;
    }

    const proxyConfig = sharedStatsigClient().getDynamicConfig(
      'proxy_audio_through_audio.relisten.net'
    );
    const urlReplacements = proxyConfig.get('url_replacements', {
      '://archive.org/': '://audio.relisten.net/archive.org/',
      '://phish.in/': '://audio.relisten.net/phish.in/',
    });

    for (const [key, value] of Object.entries(urlReplacements)) {
      url = url.replace(key, value);
    }

    return url;
  }

  /**
   * A URL path ending in .m4a selects AAC. If a source serves AAC without that
   * suffix, native ftyp sniffing would be the fallback.
   */
  streamingAudio(resolvedUrl?: string): {
    codec: RelistenAudioCodec | undefined;
    canDownload: boolean;
  } {
    const sourceUrl = this.mp3Url || this.flacUrl;
    // Eligibility follows the source URL. The decoder receives the URL after proxy rewriting.
    const sourceIsM4A = isM4AUrl(sourceUrl);
    const streamIsM4A =
      resolvedUrl === undefined || resolvedUrl === sourceUrl ? sourceIsM4A : isM4AUrl(resolvedUrl);
    return {
      codec: streamIsM4A ? 'aac' : undefined,
      canDownload: sourceIsM4A ? Platform.OS === 'ios' : !!this.mp3Url,
    };
  }

  supportsOfflineDownload() {
    return this.streamingAudio().canDownload;
  }

  private _humanizedDuration?: string;
  get humanizedDuration() {
    if (!this._humanizedDuration && this.duration) {
      this._humanizedDuration = trackDuration(this.duration);
    }

    return this._humanizedDuration;
  }

  downloadedFileLocation(codec = this.offlineInfo?.codec ?? 'mp3') {
    return Paths.join(OFFLINE_DIRECTORY, `${this.uuid}.${codec === 'aac' ? 'm4a' : 'mp3'}`);
  }

  playable(shouldMakeNetworkRequests: boolean) {
    if (shouldMakeNetworkRequests) {
      return true;
    }

    return this.offlineInfo?.isPlayableOffline() === true;
  }
}
