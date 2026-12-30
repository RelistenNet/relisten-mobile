import { GestureHandlerRootView } from 'react-native-gesture-handler';
import 'react-native-reanimated';
import 'react-native-svg';
import {
  DarkTheme,
  DefaultTheme,
  Slot,
  SplashScreen,
  ThemeProvider,
  useNavigationContainerRef,
  usePathname,
  useRootNavigationState,
} from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Realm } from '@realm/react';
import NetInfo from '@react-native-community/netinfo';

import { RelistenApiProvider, useRelistenApi } from '@/relisten/api/context';
import { prepareRealmForUse, RealmProvider, setRealm, useRealm } from '@/relisten/realm/schema';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { StatusBar } from 'expo-status-bar';

import '@/relisten/util/dayjs_setup';
import { PropsWithChildren, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useCacheAssets from './useCacheAssets';

import { RelistenPlayerProvider } from '@/relisten/player/relisten_player_hooks';
import { RelistenPlayerBottomBarProvider } from '@/relisten/player/ui/player_bar_layout';
import { PlayerPresentationProvider } from '@/relisten/player/ui/player_presentation';
import { PlayerPresentationOverlay } from '@/relisten/player/ui/player_presentation_overlay';
import { AudioAdjustmentCoordinator } from '@/relisten/player/audio_adjustments/audio_adjustment_coordinator';
import { RelistenCastProvider } from '@/relisten/casting/cast_provider';
import { ToastHost } from '@/relisten/components/toast_host';
import { NowPlayingShareImageHost } from '@/relisten/player/share_image/now_playing_share_image';
import { PlaybackHistoryReporterComponent } from '@/relisten/components/playback_history_reporter';
import { LastFmReporterComponent } from '@/relisten/lastfm/lastfm_reporter_component';
import { LastFmAuthListener } from '@/relisten/lastfm/lastfm_auth_listener';
import * as Sentry from '@sentry/react-native';
import { configureReanimatedLogger, ReanimatedLogLevel } from 'react-native-reanimated';
import { enableFreeze } from 'react-native-screens';
import { AppState, LogBox } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useCarPlaySetup } from '@/relisten/carplay/useCarPlaySetup';
import {
  RootServicesProvider,
  useRootLibraryIndex,
  useRootUserSettingsStore,
} from '@/relisten/realm/root_services';
import { AccountProvider, useAccountScope } from '@/relisten/accounts/account_context';
import { sharedStatsigClient } from '@/relisten/events';
import { FavoriteSyncCoordinator } from '@/relisten/library/favorite_sync_coordinator';
import { PlaylistSyncCoordinator } from '@/relisten/playlists/sync/playlist_sync_coordinator';
import { SonosCoordinator } from '@/relisten/sonos/sonos_coordinator';
import { PlaylistPlaybackRecovery } from '@/relisten/playlists/ui/playlist_playback_recovery';
import { PlaylistStartupPurge } from '@/relisten/playlists/ui/playlist_startup_purge';
import {
  createRouteDebugSignature,
  describeNavigationStack,
  isVerboseProfileLoggingEnabled,
  logRouteDebug,
} from '@/relisten/util/profile_logging';
import { PlaybackAccountTransitionEffects } from '@/relisten/player/playback_account_transition_effects';
import { RelistenPlayer } from '@/relisten/player/relisten_player';
import { createStartupPreparationRunner } from '@/relisten/realm/startup_preparation_runner';

// Relisten uses connection type and isConnected, so HTTP reachability probes are unnecessary.
NetInfo.configure({ reachabilityShouldRun: () => false });

// c.f. https://github.com/meliorence/react-native-render-html/issues/661#issuecomment-2453476566
LogBox.ignoreLogs([/Support for defaultProps will be removed/]);
enableFreeze(true);

SplashScreen.preventAutoHideAsync();

configureReanimatedLogger({
  level: ReanimatedLogLevel.warn,
  // re-enable when react-native-awesome-slider stops logging these continually:
  // Reading from `value` during component render. Please ensure that you do not access the `value` property or use `get` method of a shared value while React is rendering a component.
  strict: false, // Reanimated runs in strict mode by default
});

// Construct a new integration instance. This is needed to communicate between the integration and React
const navigationIntegration = Sentry.reactNavigationIntegration({
  enableTimeToInitialDisplay: true,
});

if (!__DEV__) {
  Sentry.init({
    dsn: 'https://11ea7022f688b7e51be3d304533ae364@o4508928035717120.ingest.us.sentry.io/4508928038404096',
    debug: __DEV__, // If `true`, Sentry will try to print out useful debugging information if something goes wrong with sending the event. Set it to `false` in production
    tracesSampleRate: 1.0, // Set tracesSampleRate to 1.0 to capture 100% of transactions for tracing. Adjusting this value in production.
    integrations: [
      // Pass integration
      navigationIntegration,
      Sentry.feedbackIntegration({
        // @ts-expect-error sentry's typing is off
        imagePicker: ImagePicker,
      }),
    ],
    enableNativeFramesTracking: true, // Tracks slow and frozen frames in the application
    enableAppStartTracking: !__DEV__,
  });
} else {
  Sentry.init({});
}

function RealmStartupGate({ children }: PropsWithChildren) {
  const realm = useRealm();
  const [readyRealm, setReadyRealm] = useState<Realm>();

  useEffect(() => {
    const preparation = createStartupPreparationRunner({
      prepare: () => prepareRealmForUse(realm).then(() => undefined),
      onReady: () => setReadyRealm(realm),
      onError: (error) => {
        console.warn('Realm startup preparation is waiting to retry', error);
      },
    });

    // Root services install live Realm listeners, so repairs and the account reset must
    // finish before they mount. A protected-storage failure retries after device unlock.
    preparation.request();
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        preparation.request();
      }
    });

    return () => {
      preparation.dispose();
      appStateSubscription.remove();
      // React Strict Mode runs effect cleanup during the initial mount cycle in development.
      // Keep the realm reference stable there to avoid transient startup churn.
      if (!__DEV__) {
        setRealm(undefined);
      }
    };
  }, [realm]);

  return readyRealm === realm ? children : null;
}

function AccountProviderBridge({ children }: { children: React.ReactNode }) {
  const realm = useRealm();
  const transitionEffects = useMemo(
    () => new PlaybackAccountTransitionEffects(RelistenPlayer.DEFAULT_INSTANCE, realm),
    [realm]
  );

  return (
    <AccountProvider realm={realm} transitionEffects={transitionEffects}>
      {children}
    </AccountProvider>
  );
}

function StatsigUserSync() {
  const { isAuthenticated, userId } = useAccountScope();
  const statsigUserId = isAuthenticated ? userId : null;

  useEffect(() => {
    void sharedStatsigClient().updateUserAsync(statsigUserId ? { userID: statsigUserId } : {});
  }, [statsigUserId]);

  return null;
}

function CarPlayBootstrap() {
  const realm = useRealm();
  const { apiClient } = useRelistenApi();
  const libraryIndex = useRootLibraryIndex();
  const userSettingsStore = useRootUserSettingsStore();
  const { generation } = useAccountScope();

  useCarPlaySetup(apiClient, realm, libraryIndex, userSettingsStore, generation);

  return null;
}

function TabLayout() {
  const realmRef = useRef<Realm | null>(null);

  const navigation = useNavigationContainerRef();
  const rootNavigationState = useRootNavigationState();
  const pathname = usePathname();
  const [hasRootViewLayoutFinished, setHasRootViewLayoutFinished] = useState(false);
  const previousRouteSignatureRef = useRef<string | null>(null);
  const previousRouteLabelRef = useRef<string | null>(null);

  const isAppReady = useCacheAssets();

  // https://docs.expo.dev/versions/latest/sdk/splash-screen/#usage
  const onLayoutRootView = useCallback(async () => {
    if (hasRootViewLayoutFinished) return;

    setHasRootViewLayoutFinished(true);
  }, [hasRootViewLayoutFinished, setHasRootViewLayoutFinished]);

  useEffect(() => {
    if (isAppReady && rootNavigationState?.key && hasRootViewLayoutFinished) {
      SplashScreen.hideAsync();
    }
  }, [hasRootViewLayoutFinished, isAppReady, rootNavigationState?.key]);

  useEffect(() => {
    if (navigation?.current) {
      navigationIntegration.registerNavigationContainer(navigation);
    }
  }, [navigation]);

  useEffect(() => {
    if (!isVerboseProfileLoggingEnabled()) {
      return;
    }

    const stack = describeNavigationStack(navigation.getRootState());
    const routeSignature = createRouteDebugSignature(pathname, stack);
    const previousRouteSignature = previousRouteSignatureRef.current;
    if (previousRouteSignature === routeSignature) {
      return;
    }

    const previousRouteLabel = previousRouteLabelRef.current ?? '<initial>';

    logRouteDebug(`commit ${previousRouteLabel} -> ${pathname} stack=${stack}`);
    previousRouteSignatureRef.current = routeSignature;
    previousRouteLabelRef.current = pathname;
  }, [navigation, pathname]);

  return (
    <RealmProvider realmRef={realmRef} closeOnUnmount={false}>
      <RealmStartupGate>
        <AccountProviderBridge>
          <RootServicesProvider>
            <RelistenApiProvider>
              <RelistenPlayerProvider>
                <RelistenCastProvider>
                  <StatsigUserSync />
                  <PlaybackHistoryReporterComponent />
                  <FavoriteSyncCoordinator />
                  <PlaylistSyncCoordinator />
                  <SonosCoordinator />
                  <PlaylistPlaybackRecovery />
                  <PlaylistStartupPurge />
                  <LastFmReporterComponent />
                  <LastFmAuthListener />
                  <AudioAdjustmentCoordinator />
                  <CarPlayBootstrap />
                  <ThemeProvider
                    value={{
                      dark: true,
                      colors: {
                        ...DarkTheme.colors,
                        primary: 'rgb(0,157,193)',
                        background: RelistenBlue[900],
                        card: '#001114',
                      },
                      fonts: DefaultTheme.fonts,
                    }}
                  >
                    <RelistenPlayerBottomBarProvider>
                      <PlayerPresentationProvider>
                        <GestureHandlerRootView className="flex-1" onLayout={onLayoutRootView}>
                          <SafeAreaProvider>
                            {/* */}
                            <StatusBar style="light" />
                            {/* Before the screens, which cover its frame while it's captured. */}
                            <NowPlayingShareImageHost />
                            <Slot />
                            <PlayerPresentationOverlay />
                            <ToastHost />
                          </SafeAreaProvider>
                        </GestureHandlerRootView>
                      </PlayerPresentationProvider>
                    </RelistenPlayerBottomBarProvider>
                  </ThemeProvider>
                </RelistenCastProvider>
              </RelistenPlayerProvider>
            </RelistenApiProvider>
          </RootServicesProvider>
        </AccountProviderBridge>
      </RealmStartupGate>
    </RealmProvider>
  );
}

// Wrap the Root Layout route component with `Sentry.wrap` to capture gesture info and profiling data.
export default Sentry.wrap(TabLayout);
