import { FlashList, FlashListProps, ListRenderItem } from '@shopify/flash-list';
import { ReactElement, useMemo } from 'react';
import { ListLoadingIndicator, ListLayout } from './list_loading_indicator';
export { ListLoadingIndicator } from './list_loading_indicator';
import { RefreshControl } from 'react-native';
import Animated from 'react-native-reanimated';
import type { RelistenObject } from '../realm/relisten_object';
import { ItemSeparator } from './item_separator';
import { LoadNotice, useRefreshContext } from './refresh_context';
import { SectionHeader } from './section_header';
import { usePlayerBottomScrollViewProps } from '@/relisten/player/ui/player_bar_layout';

export interface RelistenSection<T> {
  data: ReadonlyArray<T>;
  headerComponent?: ReactElement;
  metadata?: number;
  sectionKey?: string;
  sectionTitle?: string;
}

export type RelistenSectionHeader = {
  sectionKey?: string;
  sectionTitle: string;
  metadata?: number;
  headerComponent?: ReactElement;
};

export type RelistenSectionData<T> = ReadonlyArray<RelistenSection<T>>;

type ListItem<T> =
  | { rawItem: T; keyPrefix?: string }
  | RelistenSectionHeader
  | { slot: 'header' | 'controls' | 'loading' | 'notice' | 'spacer' };

export type RelistenSectionListProps<T> = Omit<
  FlashListProps<ListItem<T>>,
  'data' | 'renderItem'
> & {
  data: RelistenSectionData<T>;
  renderItem: ListRenderItem<T>;
  renderSectionHeader?: (item: RelistenSectionHeader) => ReactElement;
  adjustsForPlayerBottomBar?: boolean;
  controls?: ReactElement;
  loadingLayout?: ListLayout;
  hasUnfilteredRows?: boolean;
  pullToRefresh?: boolean;
  stickySectionHeadersEnabled?: boolean;
};

const ReanimatedFlashList = Animated.createAnimatedComponent(FlashList) as typeof FlashList;

export const RelistenSectionList = <T extends RelistenObject>({
  data,
  renderItem,
  adjustsForPlayerBottomBar = true,
  controls,
  loadingLayout,
  hasUnfilteredRows: unfiltered,
  pullToRefresh = false,
  renderSectionHeader,
  ListHeaderComponent,
  stickySectionHeadersEnabled = false,
  ...props
}: RelistenSectionListProps<T>) => {
  const { onRefresh, refreshing, loading, offline, failed, showCached } = useRefreshContext(
    /* refreshRequired= */ false
  );
  const playerBottomScrollViewProps = usePlayerBottomScrollViewProps({
    contentInsetAdjustmentBehavior: props.contentInsetAdjustmentBehavior,
    contentContainerStyle: props.contentContainerStyle,
    scrollIndicatorInsets: props.scrollIndicatorInsets,
  });
  const hasUnfilteredRows = unfiltered ?? data.some((section) => section.data.length > 0);
  const showNotice = failed || (offline && !hasUnfilteredRows);
  const shouldPullToRefresh = pullToRefresh && !offline;
  const internalData = useMemo(() => {
    const items: ListItem<T>[] = [];
    if (ListHeaderComponent) items.push({ slot: 'header' });
    if (controls) items.push({ slot: 'controls' });
    if (loading || showNotice) {
      // Keep the FlashList workaround for a single status row (Shopify/flash-list#727).
      items.push({ slot: 'spacer' }, { slot: loading ? 'loading' : 'notice' });
      if (loading || !hasUnfilteredRows) return items;
    }

    for (const section of data) {
      const { sectionTitle, metadata, headerComponent } = section;
      const keyPrefix = section.sectionKey ?? sectionTitle;
      if (sectionTitle) {
        items.push({ sectionTitle, sectionKey: keyPrefix, metadata, headerComponent });
      }
      for (const rawItem of section.data) items.push({ rawItem, keyPrefix });
    }
    return items;
  }, [ListHeaderComponent, controls, data, showNotice, loading, hasUnfilteredRows]);

  const stickyHeaderIndices = useMemo(
    () =>
      stickySectionHeadersEnabled
        ? internalData.flatMap((item, index) =>
            'sectionTitle' in item || ('slot' in item && item.slot === 'controls') ? [index] : []
          )
        : undefined,
    [internalData, stickySectionHeadersEnabled]
  );

  return (
    <ReanimatedFlashList
      {...props}
      data={internalData}
      keyboardShouldPersistTaps="handled"
      ItemSeparatorComponent={ItemSeparator}
      getItemType={(item) =>
        'rawItem' in item ? 'row' : 'slot' in item ? item.slot : 'sectionHeader'
      }
      keyExtractor={(item) => {
        if ('slot' in item) return item.slot;
        if ('sectionTitle' in item) return item.sectionKey ?? item.sectionTitle;
        // The same artist can appear in both Favorites and Featured.
        return item.keyPrefix ? [item.keyPrefix, item.rawItem.uuid].join(':') : item.rawItem.uuid;
      }}
      renderItem={(props) => {
        const { item } = props;
        if ('rawItem' in item) return renderItem({ ...props, item: item.rawItem });
        if ('sectionTitle' in item) {
          return renderSectionHeader ? (
            renderSectionHeader(item)
          ) : (
            <SectionHeader title={item.sectionTitle} />
          );
        }
        switch (item.slot) {
          case 'header':
            return ListHeaderComponent as ReactElement;
          case 'controls':
            return controls ?? null;
          case 'spacer':
            return null;
          case 'loading':
            return (
              <ListLoadingIndicator
                layout={loadingLayout}
                onShowCached={hasUnfilteredRows ? showCached : undefined}
              />
            );
          case 'notice':
            return <LoadNotice hasRows={hasUnfilteredRows} />;
        }
      }}
      refreshing={refreshing}
      refreshControl={
        shouldPullToRefresh ? (
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        ) : undefined
      }
      contentInsetAdjustmentBehavior={
        adjustsForPlayerBottomBar
          ? playerBottomScrollViewProps.contentInsetAdjustmentBehavior
          : props.contentInsetAdjustmentBehavior
      }
      contentContainerStyle={
        adjustsForPlayerBottomBar
          ? playerBottomScrollViewProps.contentContainerStyle
          : props.contentContainerStyle
      }
      scrollIndicatorInsets={
        adjustsForPlayerBottomBar
          ? playerBottomScrollViewProps.scrollIndicatorInsets
          : props.scrollIndicatorInsets
      }
      stickyHeaderIndices={stickyHeaderIndices}
    />
  );
};
