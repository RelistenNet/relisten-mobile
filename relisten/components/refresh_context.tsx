import React, { PropsWithChildren, useContext, useState } from 'react';
import { View } from 'react-native';
import { NetworkBackedResults } from '../realm/network_backed_results';
import { useShouldMakeNetworkRequests } from '../util/netinfo';
import Plur from './plur';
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
export const RefreshContextProvider = ({
  children,
  networkBackedResults: results,
}: PropsWithChildren<{
  networkBackedResults?: NetworkBackedResults<unknown>;
}>) => {
  const online = useShouldMakeNetworkRequests();
  const [refreshing, setRefreshing] = useState(false);
  const [showCached, setShowCached] = useState(false);
  if (!results) return children;

  const onRefresh = () => {
    setRefreshing(true);
    return Promise.resolve(results.refresh(true)).finally(() => setRefreshing(false));
  };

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
  const { offline, onRefresh, refreshing } = useRefreshContext();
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
        <RelistenButton intent="outline" disabled={refreshing} onPress={onRefresh}>
          {refreshing ? 'Retrying...' : 'Try again'}
        </RelistenButton>
      )}
    </View>
  );
}

export function BrowseCount({ word, count }: { word: string; count: number }) {
  const { loading, offline, failed } = useRefreshContext();
  return (
    <RelistenText className="text-l w-full pb-2 text-center italic text-gray-400">
      {loading || (!count && (failed || offline)) ? ' ' : <Plur word={word} count={count} />}
    </RelistenText>
  );
}
