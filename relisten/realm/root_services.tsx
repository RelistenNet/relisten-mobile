import { useAccountScopeSource, useAccountsApiClient } from '@/relisten/accounts/account_context';
import { RelistenApiClient } from '@/relisten/api/client';
import { AnonymousLibraryImportService } from '@/relisten/library/anonymous_library_import';
import { FavoriteMetadataHydrator } from '@/relisten/library/favorite_metadata_hydrator';
import { FavoriteRepository } from '@/relisten/library/favorite_repository';
import { FavoriteSyncAdapter } from '@/relisten/library/favorite_sync_adapter';
import { LibrarySyncService } from '@/relisten/library/library_sync_service';
import { AccountPlayPull } from '@/relisten/history/account_play_pull';
import { PlaylistSyncService } from '@/relisten/playlists/sync/playlist_sync_service';
import { PlaylistSharingService } from '@/relisten/playlists/sharing/playlist_sharing_service';
import { DownloadManager } from '@/relisten/offline/download_manager';
import { AudioAdjustmentStore } from '@/relisten/player/audio_adjustments/audio_adjustment_store';
import { LibraryIndex } from '@/relisten/realm/library_index';
import type { FavoriteTargetKind } from '@/relisten/realm/models/library';
import { useRealm } from '@/relisten/realm/schema';
import { UserSettingsStore } from '@/relisten/realm/user_settings_store';
import {
  PropsWithChildren,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';

export interface RootServices {
  libraryIndex: LibraryIndex;
  favoriteRepository: FavoriteRepository;
  favoriteMetadataHydrator: FavoriteMetadataHydrator;
  favoriteSyncAdapter: FavoriteSyncAdapter;
  librarySyncService: LibrarySyncService;
  playlistSyncService: PlaylistSyncService;
  playlistSharingService: PlaylistSharingService;
  anonymousLibraryImportService: AnonymousLibraryImportService;
  userSettingsStore: UserSettingsStore;
  audioAdjustmentStore: AudioAdjustmentStore;
}

const RootServicesContext = createContext<RootServices | undefined>(undefined);

export function RootServicesProvider({ children }: PropsWithChildren) {
  const realm = useRealm();
  const accountScopeSource = useAccountScopeSource();
  const accountsApi = useAccountsApiClient();

  const services = useMemo<RootServices>(() => {
    const favoriteRepository = new FavoriteRepository(realm, accountScopeSource);
    const favoriteSyncAdapter = new FavoriteSyncAdapter(favoriteRepository);
    const favoriteMetadataHydrator = new FavoriteMetadataHydrator(
      favoriteRepository,
      new RelistenApiClient()
    );
    const librarySyncService = new LibrarySyncService(
      favoriteRepository,
      favoriteSyncAdapter,
      accountsApi,
      new AccountPlayPull(realm, accountsApi, new RelistenApiClient())
    );
    const playlistSyncService = new PlaylistSyncService(realm, accountsApi, accountScopeSource);
    return {
      favoriteMetadataHydrator,
      libraryIndex: new LibraryIndex(realm, accountScopeSource),
      favoriteRepository,
      favoriteSyncAdapter,
      librarySyncService,
      playlistSyncService,
      playlistSharingService: new PlaylistSharingService(
        realm,
        accountsApi,
        accountScopeSource,
        // The favorite sync has no plain "pull now"; a run always pulls the
        // library, and `retryNow` is its only way to ask for one. It also ends
        // a backoff early, which is fine here: it is called only after an
        // account request just succeeded, so the service is reachable.
        () => librarySyncService.retryNow()
      ),
      anonymousLibraryImportService: new AnonymousLibraryImportService(favoriteRepository),
      userSettingsStore: new UserSettingsStore(realm),
      audioAdjustmentStore: new AudioAdjustmentStore(realm),
    };
  }, [accountScopeSource, accountsApi, realm]);

  useEffect(() => {
    return () => {
      services.librarySyncService.stop();
      services.playlistSyncService.stop();
      services.libraryIndex.tearDown();
      services.userSettingsStore.tearDown();
    };
  }, [services]);

  return <RootServicesContext.Provider value={services}>{children}</RootServicesContext.Provider>;
}

function useRootServices() {
  const services = useContext(RootServicesContext);

  if (!services) {
    throw new Error('RootServicesProvider is required');
  }

  return services;
}

const NOOP_UNSUBSCRIBE = () => {};

function useKeyedLibraryIndexSubscription(
  libraryIndex: LibraryIndex,
  key: string | null | undefined,
  subscribe: (key: string, listener: () => void) => () => void,
  getSnapshot: (key: string) => number
) {
  useSyncExternalStore(
    key ? (listener) => subscribe(key, listener) : () => NOOP_UNSUBSCRIBE,
    key ? () => getSnapshot(key) : () => 0,
    key ? () => getSnapshot(key) : () => 0
  );

  return libraryIndex;
}

export function useLibraryIndex() {
  const { libraryIndex } = useRootServices();

  useSyncExternalStore(libraryIndex.subscribe, libraryIndex.getSnapshot, libraryIndex.getSnapshot);

  return libraryIndex;
}

export function useLibraryMembershipIndex() {
  const { libraryIndex } = useRootServices();

  useSyncExternalStore(
    libraryIndex.subscribeLibraryMembership,
    libraryIndex.getLibraryMembershipSnapshot,
    libraryIndex.getLibraryMembershipSnapshot
  );

  return libraryIndex;
}

export function useLibraryMembershipRevision() {
  const { libraryIndex } = useRootServices();

  return useSyncExternalStore(
    libraryIndex.subscribeLibraryMembership,
    libraryIndex.getLibraryMembershipSnapshot,
    libraryIndex.getLibraryMembershipSnapshot
  );
}

/**
 * Returns the immutable-by-convention set snapshot for one favorite type.
 * LibraryIndex replaces the set before notifying, which gives React a useful
 * identity change instead of asking list code to depend on a mutable service.
 */
export function useFavoriteCatalogUuids(targetKind: FavoriteTargetKind) {
  const { libraryIndex } = useRootServices();

  return useSyncExternalStore(
    libraryIndex.subscribeLibraryMembership,
    () => libraryIndex.favoriteCatalogUuids(targetKind),
    () => libraryIndex.favoriteCatalogUuids(targetKind)
  );
}

/** Exact show UUIDs rendered by My Library, including source-derived membership. */
export function useLibraryShowCatalogUuids() {
  const { libraryIndex } = useRootServices();

  return useSyncExternalStore(
    libraryIndex.subscribeLibraryMembership,
    () => libraryIndex.libraryShowCatalogUuids(),
    () => libraryIndex.libraryShowCatalogUuids()
  );
}

export function useLibraryArtistCatalogUuids() {
  const { libraryIndex } = useRootServices();
  const snapshot = () => libraryIndex.libraryArtistCatalogUuids();
  return useSyncExternalStore(libraryIndex.subscribeLibraryMembership, snapshot, snapshot);
}

export function useLibraryYearCatalogUuids() {
  const { libraryIndex } = useRootServices();
  const snapshot = () => libraryIndex.libraryYearCatalogUuids();
  return useSyncExternalStore(libraryIndex.subscribeLibraryMembership, snapshot, snapshot);
}

// Filters need the sets themselves as dependencies. The index keeps its
// identity when a recording becomes playable or its last track is removed.
export function useOfflineCatalogUuids(kind: 'artist' | 'year' | 'show' | 'source') {
  const { libraryIndex } = useRootServices();
  const snapshot = () => libraryIndex.offlineCatalogUuids(kind);
  return useSyncExternalStore(libraryIndex.subscribeOfflineAvailability, snapshot, snapshot);
}

export function useFavoriteRepository() {
  return useRootServices().favoriteRepository;
}

export function useFavoriteSyncAdapter() {
  return useRootServices().favoriteSyncAdapter;
}

export function useLibrarySyncService() {
  return useRootServices().librarySyncService;
}

export function usePlaylistSyncService() {
  return useRootServices().playlistSyncService;
}

export function usePlaylistSharingService() {
  return useRootServices().playlistSharingService;
}

export function useAnonymousLibraryImportService() {
  return useRootServices().anonymousLibraryImportService;
}

export function useAudioAdjustmentStore() {
  return useRootServices().audioAdjustmentStore;
}

export function useOfflineAvailabilityIndex() {
  const { libraryIndex } = useRootServices();

  useSyncExternalStore(
    libraryIndex.subscribeOfflineAvailability,
    libraryIndex.getOfflineAvailabilitySnapshot,
    libraryIndex.getOfflineAvailabilitySnapshot
  );

  return libraryIndex;
}

export function useRemainingDownloadsCount() {
  const { libraryIndex } = useRootServices();

  useSyncExternalStore(
    DownloadManager.SHARED_INSTANCE.subscribeRemainingDownloads,
    libraryIndex.getRemainingDownloadsSnapshot,
    libraryIndex.getRemainingDownloadsSnapshot
  );

  return useSyncExternalStore(
    libraryIndex.subscribeRemainingDownloads,
    libraryIndex.getRemainingDownloadsSnapshot,
    libraryIndex.getRemainingDownloadsSnapshot
  );
}

export function useHasRemainingDownloads() {
  return useRemainingDownloadsCount() > 0;
}

export function useArtistIsInLibrary(artistUuid?: string | null) {
  const { libraryIndex: rootLibraryIndex } = useRootServices();
  const libraryIndex = useKeyedLibraryIndexSubscription(
    rootLibraryIndex,
    artistUuid,
    rootLibraryIndex.subscribeArtistLibrary,
    rootLibraryIndex.getArtistLibrarySnapshot
  );

  return libraryIndex.artistIsInLibrary(artistUuid);
}

export function useYearIsInLibrary(yearUuid?: string | null) {
  const { libraryIndex: rootLibraryIndex } = useRootServices();
  const libraryIndex = useKeyedLibraryIndexSubscription(
    rootLibraryIndex,
    yearUuid,
    rootLibraryIndex.subscribeYearLibrary,
    rootLibraryIndex.getYearLibrarySnapshot
  );

  return libraryIndex.yearIsInLibrary(yearUuid);
}

export function useShowIsInLibrary(showUuid?: string | null) {
  const { libraryIndex: rootLibraryIndex } = useRootServices();
  const libraryIndex = useKeyedLibraryIndexSubscription(
    rootLibraryIndex,
    showUuid,
    rootLibraryIndex.subscribeShowLibrary,
    rootLibraryIndex.getShowLibrarySnapshot
  );

  return libraryIndex.showIsInLibrary(showUuid);
}

export function useArtistHasOfflineTracks(artistUuid?: string | null) {
  const { libraryIndex: rootLibraryIndex } = useRootServices();
  const libraryIndex = useKeyedLibraryIndexSubscription(
    rootLibraryIndex,
    artistUuid,
    rootLibraryIndex.subscribeArtistOfflineTracks,
    rootLibraryIndex.getArtistOfflineTracksSnapshot
  );

  return libraryIndex.artistHasOfflineTracks(artistUuid);
}

export function useYearHasOfflineTracks(yearUuid?: string | null) {
  const { libraryIndex: rootLibraryIndex } = useRootServices();
  const libraryIndex = useKeyedLibraryIndexSubscription(
    rootLibraryIndex,
    yearUuid,
    rootLibraryIndex.subscribeYearOfflineTracks,
    rootLibraryIndex.getYearOfflineTracksSnapshot
  );

  return libraryIndex.yearHasOfflineTracks(yearUuid);
}

export function useShowHasOfflineTracks(showUuid?: string | null) {
  const { libraryIndex: rootLibraryIndex } = useRootServices();
  const libraryIndex = useKeyedLibraryIndexSubscription(
    rootLibraryIndex,
    showUuid,
    rootLibraryIndex.subscribeShowOfflineTracks,
    rootLibraryIndex.getShowOfflineTracksSnapshot
  );

  return libraryIndex.showHasOfflineTracks(showUuid);
}

export function useSourceHasOfflineTracks(sourceUuid?: string | null) {
  const { libraryIndex: rootLibraryIndex } = useRootServices();
  const libraryIndex = useKeyedLibraryIndexSubscription(
    rootLibraryIndex,
    sourceUuid,
    rootLibraryIndex.subscribeSourceOfflineTracks,
    rootLibraryIndex.getSourceOfflineTracksSnapshot
  );

  return libraryIndex.sourceHasOfflineTracks(sourceUuid);
}

export function useUserSettingsStore() {
  return useRootServices().userSettingsStore;
}

export function useRootLibraryIndex() {
  return useRootServices().libraryIndex;
}

export function useRootUserSettingsStore() {
  return useRootServices().userSettingsStore;
}

export function useFavoriteMetadataHydrator() {
  return useRootServices().favoriteMetadataHydrator;
}
