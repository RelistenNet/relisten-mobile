import React, { PropsWithChildren, useContext, useState } from 'react';
import { View } from 'react-native';
import { NetworkBackedResults } from '../realm/network_backed_results';
import { useShouldMakeNetworkRequests } from '../util/netinfo';
import { RelistenButton } from './relisten_button';
import { RelistenText } from './relisten_text';

export interface RefreshContextProps {
  loading: boolean;
  refreshing: boolean;
  offline: boolean;
  failed: boolean;
  onRefresh: () => void;
  showCached: () => void;
}

export const RefreshContext = React.createContext<RefreshContextProps | undefined>(undefined);
export const RefreshContextProvider = <T extends object>({
  children,
  networkBackedResults: results,
}: PropsWithChildren<{
  networkBackedResults?: NetworkBackedResults<T | undefined>;
}>) => {
  const online = useShouldMakeNetworkRequests();
  const [refreshing, setRefreshing] = useState(false);
  const [showCached, setShowCached] = useState(false);
  if (!results) return children;

  async function onRefresh() {
    setRefreshing(true);
    try {
      await results?.refresh(true);
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <RefreshContext.Provider
      value={{
        loading: online && results.isNetworkLoading && !showCached,
        refreshing,
        offline: !online,
        failed: online && !!results.errors?.length,
        onRefresh,
        showCached: () => setShowCached(true),
      }}
    >
      {children}
    </RefreshContext.Provider>
  );
};

const idle = {
  loading: false,
  refreshing: false,
  offline: false,
  failed: false,
  onRefresh: () => {},
  showCached: () => {},
};
export const useRefreshContext = (refreshRequired = true) => {
  const context = useContext(RefreshContext);
  if (!context && refreshRequired) throw new Error('Missing RefreshContextProvider');
  return context ?? idle;
};

export function LoadNotice({ hasRows = false }: { hasRows?: boolean }) {
  const { offline, onRefresh } = useRefreshContext();
  return (
    <View className="items-center gap-2 px-4 py-4">
      <RelistenText>
        {offline
          ? 'Connect to the internet to load this page.'
          : hasRows
            ? 'Could not refresh. Cached results may be incomplete.'
            : 'Could not load this page.'}
      </RelistenText>
      {!offline && (
        <RelistenButton intent="outline" onPress={onRefresh}>
          Try again
        </RelistenButton>
      )}
    </View>
  );
}
