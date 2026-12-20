import { useFocusEffect } from 'expo-router';
import { PropsWithChildren, Ref, useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  useAnimatedValue,
  ScrollView,
  TextInput,
  TextInputInstance,
  TouchableOpacity,
  View,
} from 'react-native';
import { SortDivider, SortMenu } from './sort_menu';
import { FilterBarButtons } from '@/relisten/components/filtering/filter_bar_buttons';
import type { RelistenObject } from '@/relisten/realm/relisten_object';
import {
  FilterControl,
  type FilteringContextProps,
  useFilters,
} from '@/relisten/components/filtering/filters';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { MaterialIcons } from '@expo/vector-icons';

export function NonSearchFilterBar<K extends string>({
  children,
  filters,
  onFilterButtonPress,
  enterSearch,
  pinSearch,
}: PropsWithChildren & {
  filters: ReadonlyArray<FilterControl<K>>;
  onFilterButtonPress: (filter: FilterControl<K>) => void;
  enterSearch?: () => void;
  pinSearch?: boolean;
}) {
  const searchButton = enterSearch && filters.some((f) => f.hasSearchFilter) && (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel="Search"
      className={pinSearch ? 'min-h-[44px] w-11 items-center justify-center' : 'pr-3 pt-1'}
      onPress={enterSearch}
    >
      <MaterialIcons name="search" color="white" size={24} />
    </TouchableOpacity>
  );
  const buttons = <FilterBarButtons filters={filters} onFilterButtonPress={onFilterButtonPress} />;

  if (pinSearch) {
    return (
      <View className="min-h-[56px] w-full flex-row items-center">
        {searchButton}
        {searchButton && <View className="h-6 w-px bg-white/15" />}
        <FilterStrip>
          {children}
          {buttons}
        </FilterStrip>
      </View>
    );
  }

  return (
    <View className="flex min-h-[56px] w-full flex-row items-center space-x-3 px-4 py-3">
      {searchButton}
      {children}
      {buttons}
    </View>
  );
}

function FilterStrip({ children }: PropsWithChildren) {
  const offset = useAnimatedValue(0);
  const [width, setWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);
  const overflow = contentWidth - width;
  const fadeWidth = Math.min(24, overflow);

  return (
    <View className="flex-1" onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <Animated.ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ alignItems: 'center', paddingHorizontal: 10, paddingVertical: 6 }}
        onContentSizeChange={setContentWidth}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: offset } } }], {
          useNativeDriver: true,
        })}
        scrollEventThrottle={16}
      >
        {children}
      </Animated.ScrollView>
      {width > 0 &&
        overflow > 0 &&
        (['left', 'right'] as const).map((edge) => (
          <Animated.View
            key={edge}
            pointerEvents="none"
            className="absolute inset-y-0 w-6"
            style={{
              [edge]: 0,
              backgroundImage: `linear-gradient(to ${edge}, ${RelistenBlue[800]}00, ${RelistenBlue[800]})`,
              opacity: offset.interpolate({
                inputRange: edge === 'left' ? [0, fadeWidth] : [overflow - fadeWidth, overflow],
                outputRange: edge === 'left' ? [0, 1] : [1, 0],
                extrapolate: 'clamp',
              }),
            }}
          />
        ))}
    </View>
  );
}

export function SearchFilterBar({
  search,
  exitSearch,
  innerRef,
  searchText,
  placeholder = 'Search',
}: {
  search: (input: string) => void;
  exitSearch: () => void;
  innerRef: Ref<TextInputInstance>;
  searchText?: string;
  placeholder?: string;
}) {
  const onChangeText = (input: string) => {
    search(input);
  };

  return (
    <View className="min-h-[56px] w-full flex-1 flex-row items-center justify-between px-4 py-2">
      <View className="flex-grow">
        <TextInput
          className="rounded-lg border border-relisten-blue-600/30 p-2 px-2 text-lg text-white"
          placeholder={placeholder}
          placeholderTextColor="lightgray"
          onChangeText={onChangeText}
          value={searchText}
          // Searches match names and titles, so corrections only get in the way, and
          // one committing as the field closes would reapply a cleared search.
          autoCorrect={false}
          autoCapitalize="none"
          ref={innerRef}
        />
      </View>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Close search"
        hitSlop={{ top: 6, bottom: 6, right: 12 }}
        className="flex-shrink py-1 pl-2"
        onPress={exitSearch}
      >
        <MaterialIcons name="cancel" color="white" size={24} />
      </TouchableOpacity>
    </View>
  );
}

export function FilterBar<K extends string, T extends RelistenObject>({
  children,
  openSearch,
  initiallySearching,
}: PropsWithChildren<{ openSearch?: () => void; initiallySearching?: boolean }>) {
  const controls = useFilters<K, T>();
  const { browse, sort, filters, onFilterButtonPress } = controls;
  if (!browse || !sort) return <ControlledFilterBar {...controls}>{children}</ControlledFilterBar>;

  const chips = filters.filter((f) => f.sortDirection === undefined);
  return (
    <ControlledFilterBar
      {...controls}
      openSearch={openSearch}
      initiallySearching={initiallySearching}
      filters={chips}
      pinSearch
      searchPlaceholder={browse.searchPlaceholder}
    >
      <SortMenu groups={browse.groups} value={sort.title} onChange={onFilterButtonPress} />
      {(children || chips.some((f) => !f.hasSearchFilter)) && <SortDivider />}
      {children}
    </ControlledFilterBar>
  );
}

// Lists with mutually exclusive, screen-local filters own their selection.
export function ControlledFilterBar<K extends string>({
  children,
  filters,
  onFilterButtonPress,
  onSearchTextChanged,
  pinSearch,
  openSearch,
  initiallySearching = false,
  searchPlaceholder,
  searchText,
}: PropsWithChildren<
  Pick<
    FilteringContextProps<K, RelistenObject>,
    'filters' | 'onFilterButtonPress' | 'onSearchTextChanged' | 'searchText'
  > & {
    pinSearch?: boolean;
    openSearch?: () => void;
    initiallySearching?: boolean;
    searchPlaceholder?: string;
  }
>) {
  const [isTextFiltering, setIsTextFiltering] = useState(initiallySearching);
  const searchInputRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (isTextFiltering) {
      searchInputRef.current?.focus();
    }
  }, [searchInputRef, isTextFiltering]);

  // Leaving with the field focused (tapping a result while typing) would have
  // the native stack refocus it on the way back, scrolling the list to the top
  // to show it. Dropping focus as the screen goes away keeps the scroll place.
  useFocusEffect(
    useCallback(() => {
      return () => searchInputRef.current?.blur();
    }, [])
  );

  const field = isTextFiltering && (
    <SearchFilterBar
      placeholder={searchPlaceholder}
      search={onSearchTextChanged}
      exitSearch={() => {
        onSearchTextChanged(undefined);
        setIsTextFiltering(false);
      }}
      searchText={searchText}
      innerRef={searchInputRef}
    />
  );

  const bar = (
    <NonSearchFilterBar
      pinSearch={pinSearch}
      filters={filters}
      onFilterButtonPress={onFilterButtonPress}
      enterSearch={isTextFiltering ? undefined : (openSearch ?? (() => setIsTextFiltering(true)))}
    >
      {children}
    </NonSearchFilterBar>
  );

  if (pinSearch) {
    return (
      <View className="w-full">
        {field}
        {bar}
      </View>
    );
  }

  return (
    field || (
      <ScrollView horizontal className="w-full" keyboardShouldPersistTaps="handled">
        {bar}
      </ScrollView>
    )
  );
}
