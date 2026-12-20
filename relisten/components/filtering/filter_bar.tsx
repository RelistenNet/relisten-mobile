import { useFocusEffect } from 'expo-router';
import { PropsWithChildren, Ref, useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, TextInput, TextInputInstance, TouchableOpacity, View } from 'react-native';
import { FilterBarButtons } from '@/relisten/components/filtering/filter_bar_buttons';
import type { RelistenObject } from '@/relisten/realm/relisten_object';
import {
  FilterControl,
  type FilteringContextProps,
  useFilters,
} from '@/relisten/components/filtering/filters';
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
  enterSearch: () => void;
  pinSearch?: boolean;
}) {
  const searchButton = filters.some((f) => f.hasSearchFilter) && (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel="Search"
      className={pinSearch ? 'min-h-[44px] w-12 items-center justify-center' : 'pr-3 pt-1'}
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
        <View className="h-6 w-px bg-white/15" />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            alignItems: 'center',
            paddingHorizontal: 10,
            paddingVertical: 6,
          }}
        >
          {children}
          {buttons}
        </ScrollView>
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
}: PropsWithChildren) {
  const controls = useFilters<K, T>();
  return <ControlledFilterBar {...controls}>{children}</ControlledFilterBar>;
}

// Lists with mutually exclusive, screen-local filters own their selection.
export function ControlledFilterBar<K extends string>({
  children,
  filters,
  onFilterButtonPress,
  onSearchTextChanged,
  pinSearch,
  searchPlaceholder,
  searchText,
}: PropsWithChildren<
  Pick<
    FilteringContextProps<K, RelistenObject>,
    'filters' | 'onFilterButtonPress' | 'onSearchTextChanged' | 'searchText'
  > & { pinSearch?: boolean; searchPlaceholder?: string }
>) {
  const [isTextFiltering, setIsTextFiltering] = useState(false);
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
      enterSearch={() => setIsTextFiltering(true)}
    >
      {children}
    </NonSearchFilterBar>
  );

  if (pinSearch) {
    // Keep the scroll position so closing search reveals the selected type.
    return (
      <View className="w-full">
        <View style={{ display: isTextFiltering ? 'none' : 'flex' }}>{bar}</View>
        {field}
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
