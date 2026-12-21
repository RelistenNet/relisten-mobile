import { PlaybackHistoryReporter } from '@/relisten/playback_history_reporter';
import { retryFailedRequests } from '@/relisten/realm/network_backed_behavior';
import { useRealm } from '@/relisten/realm/schema';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import React, { PropsWithChildren, useContext, useEffect, useMemo } from 'react';
import { RelistenApiClient } from './client';
import { Platform } from 'react-native';
import { lastSignedInUserId } from '@/relisten/accounts/visible_account';
import {
  useAccountScope,
  useAccountScopeSource,
  useAccountsApiClient,
} from '@/relisten/accounts/account_context';

export const RelistenApiContext = React.createContext<
  | {
      apiClient: RelistenApiClient;
      playbackHistoryReporter: PlaybackHistoryReporter;
      selections: Map<string, unknown>;
    }
  | undefined
>(undefined);

export const RelistenApiProvider: React.FC<PropsWithChildren> = ({ children }) => {
  const realm = useRealm();
  // Public catalog selections can contain managed objects from this Realm.
  const selections = useMemo(() => new Map<string, unknown>(), [realm]);
  const apiClient = useMemo(() => new RelistenApiClient(), []);
  const shouldMakeNetworkRequests = useShouldMakeNetworkRequests();

  const scopes = useAccountScopeSource();
  const accountsApi = useAccountsApiClient();
  const { userId } = useAccountScope();

  const playbackHistoryReporter = useMemo(() => {
    return new PlaybackHistoryReporter(
      apiClient,
      realm,
      { scopes, api: accountsApi, lastSignedInUserId: () => lastSignedInUserId(realm) },
      Platform.OS
    );
  }, [realm, apiClient, scopes, accountsApi]);

  // Plays saved for an account wait until it is signed in.
  useEffect(() => {
    if (userId) {
      playbackHistoryReporter.onAccountChanged();
    }
  }, [playbackHistoryReporter, userId]);

  useEffect(() => {
    if (shouldMakeNetworkRequests) {
      playbackHistoryReporter.onNetworkAvailable();
      void retryFailedRequests(realm);
    } else {
      playbackHistoryReporter.onNetworkUnavailable();
    }
  }, [playbackHistoryReporter, shouldMakeNetworkRequests, realm]);

  return (
    <RelistenApiContext.Provider value={{ apiClient, playbackHistoryReporter, selections }}>
      {children}
    </RelistenApiContext.Provider>
  );
};

export const useRelistenApi = () => {
  const context = useContext(RelistenApiContext);

  if (context === undefined) {
    throw new Error('useRelistenApi must be used within a RelistenApiProvider');
  }

  return context;
};
