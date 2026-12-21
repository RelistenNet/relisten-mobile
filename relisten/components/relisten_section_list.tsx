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

export type FlashListRelistenRawItem<T> = { rawItem: T; keyPrefix?: string };
export type FlashListRelistenData<T> = ReadonlyArray<
  FlashListRelistenRawItem<T> | RelistenSectionHeader
>;

export type RelistenSectionListProps<T> = Omit<
  FlashListProps<FlashListRelistenRawItem<T> | RelistenSectionHeader>,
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

export const FAKE_SENTINEL = '__FAKE__';
export const LOADING_SENTINEL = '__LOADING__';
export const ERROR_SENTINEL = '__ERROR__';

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
  // you might ask why we need this
  // and you'd be correct
  // ..
  // it's to fix a flashlist bug: https://github.com/Shopify/flash-list/issues/727
  const internalData = useMemo<FlashListRelistenData<T>>(() => {
    const internalData: Array<FlashListRelistenRawItem<T> | RelistenSectionHeader> = [];

    if (ListHeaderComponent) {
      internalData.push({ sectionTitle: 'ListHeaderComponent' });
    }

    if (controls) internalData.push({ sectionTitle: 'ListControls' });

    if (loading) {
      internalData.push({ sectionTitle: FAKE_SENTINEL });
      internalData.push({ sectionTitle: LOADING_SENTINEL });
    } else if (showNotice) {
      internalData.push({ sectionTitle: FAKE_SENTINEL });
      internalData.push({ sectionTitle: ERROR_SENTINEL });
    }
    if (!loading && (!showNotice || hasUnfilteredRows)) {
      for (const section of data) {
        if (section.sectionTitle) {
          const sectionKey = section.sectionKey ?? section.sectionTitle;
          internalData.push({
            headerComponent: section.headerComponent,
            metadata: section.metadata,
            sectionKey,
            sectionTitle: section.sectionTitle,
          });
        }

        const keyPrefix = section.sectionTitle
          ? (section.sectionKey ?? section.sectionTitle)
          : undefined;
        for (const rawItem of section.data) {
          internalData.push({ rawItem, keyPrefix });
        }
      }
    }
    return internalData;
  }, [ListHeaderComponent, controls, data, showNotice, loading, hasUnfilteredRows]);

  const stickyHeaderIndices = useMemo(
    () =>
      stickySectionHeadersEnabled
        ? internalData.flatMap((item, index) => {
            if (!('sectionTitle' in item)) return [];
            if (
              item.sectionTitle === 'ListHeaderComponent' ||
              item.sectionTitle === FAKE_SENTINEL ||
              item.sectionTitle === LOADING_SENTINEL ||
              item.sectionTitle === ERROR_SENTINEL
            ) {
              return [];
            }
            return [index];
          })
        : undefined,
    [internalData, stickySectionHeadersEnabled]
  );

  return (
    <ReanimatedFlashList
      {...props}
      data={internalData}
      keyboardShouldPersistTaps="handled"
      ItemSeparatorComponent={ItemSeparator}
      getItemType={(item) => {
        // To achieve better performance, specify the type based on the item
        return 'rawItem' in item ? 'row' : 'sectionHeader';
      }}
      // stickyHeaderIndices={stickyHeaderIndices}
      keyExtractor={(item, index) => {
        if ('sectionTitle' in item) {
          return item.sectionKey ?? [item.sectionTitle, index].join(':');
        } else if ('uuid' in item.rawItem) {
          // keyPrefix is for situations where multiple sections contain the same object,
          // such as an artist appearing in both Favorites and Featured.
          return item.keyPrefix ? [item.keyPrefix, item.rawItem.uuid].join(':') : item.rawItem.uuid;
        }

        throw new Error('missing key');
      }}
      renderItem={(props) => {
        if (!props?.item) return null;

        if ('sectionTitle' in props.item) {
          // see comment above
          if (props.item.sectionTitle === 'ListHeaderComponent') {
            return ListHeaderComponent as ReactElement;
          }
          if (props.item.sectionTitle === 'ListControls') return controls ?? null;
          if (props.item.sectionTitle === FAKE_SENTINEL) {
            return null;
          }
          if (props.item.sectionTitle === LOADING_SENTINEL) {
            return (
              <ListLoadingIndicator
                layout={loadingLayout}
                onShowCached={hasUnfilteredRows ? showCached : undefined}
              />
            );
          }
          if (props.item.sectionTitle === ERROR_SENTINEL) {
            return <LoadNotice hasRows={hasUnfilteredRows} />;
          }
          if (renderSectionHeader) {
            return renderSectionHeader(props.item);
          }

          return <SectionHeader title={props.item.sectionTitle} />;
        } else if (renderItem && 'rawItem' in props.item && 'uuid' in props.item.rawItem) {
          return renderItem({
            ...props,
            item: props.item.rawItem,
          });
        }

        return null;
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
