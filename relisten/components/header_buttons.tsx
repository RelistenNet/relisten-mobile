import { FavoriteTargetButton } from '@/relisten/components/favorite_icon_button';
import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import type { FavoriteCatalogTarget } from '@/relisten/library/favorite_catalog_target';
import { useFavorite } from '@/relisten/library/favorite_hooks';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { MaterialIcons } from '@expo/vector-icons';
import { BackHandler, Platform, TouchableOpacity, View } from 'react-native';

type NativeMenuIcon = (typeof nativeMenuIcons)[keyof typeof nativeMenuIcons];

/**
 * Props for a header button that reads as text, such as Edit or Cancel.
 * expo-router draws only icon buttons in the Android header and drops text
 * ones, so Android shows `androidIcon` with the text as its accessibility
 * label. This is props rather than a component because iOS takes only direct
 * Stack.Toolbar.Button children of Stack.Toolbar.
 */
export function textToolbarButtonProps(title: string, androidIcon: NativeMenuIcon) {
  return Platform.OS === 'android'
    ? { accessibilityLabel: title, icon: androidIcon }
    : { children: title };
}

/**
 * While the screen is focused, Android's Back runs `onBack` instead of
 * leaving the screen. Modes like selecting or editing use it so Back ends the
 * mode first, the way their header button does.
 */
export function useAndroidBackHandler(onBack: () => void) {
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
  });

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') {
        return;
      }

      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        latest.current();
        return true;
      });
      return () => subscription.remove();
    }, [])
  );
}

/** Renders nothing; while mounted, Android's Back runs `onBack`. For modes shown conditionally. */
export function AndroidBackHandler({ onBack }: { onBack: () => void }) {
  useAndroidBackHandler(onBack);
  return null;
}

/**
 * The header while choosing tracks to add to a playlist: Cancel on the left,
 * Add N to Playlist on the right. Android shows ✕ and the add-to-playlist icon
 * with the count as its badge, and Back cancels.
 */
export function TrackSelectionToolbar({
  count,
  disabled = false,
  onCancel,
  onAdd,
}: {
  count: number;
  disabled?: boolean;
  onCancel: () => void;
  onAdd: () => void;
}) {
  useAndroidBackHandler(onCancel);

  // On Android the count is a badge on the icon, which screen readers also
  // announce, so the label leaves it out.
  const showsBadge = Platform.OS === 'android' && count > 0;
  const addButton = textToolbarButtonProps(
    count === 0 || showsBadge ? 'Add to Playlist' : `Add ${count} to Playlist`,
    nativeMenuIcons.addToPlaylist
  );

  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          {...textToolbarButtonProps('Cancel', nativeMenuIcons.close)}
          onPress={onCancel}
        />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button {...addButton} disabled={disabled || count === 0} onPress={onAdd}>
          {showsBadge ? (
            <Stack.Toolbar.Badge style={{ backgroundColor: RelistenBlue[400], color: 'white' }}>
              {String(count)}
            </Stack.Toolbar.Badge>
          ) : (
            addButton.children
          )}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}

export interface HeaderAction {
  /** What screen readers announce, e.g. "Share Goose". */
  label: string;
  onPress: () => void;
}

/**
 * A detail screen's favorite heart, optionally after search and share buttons, at the
 * right of its header. iOS gets native bar buttons that the system sizes and
 * spaces. Android keeps React Native buttons, since its Material icons have
 * no filled heart.
 *
 * This component, not the screen, subscribes to the favorite, so a tap
 * re-renders only the header. Rerendering a whole show list first delayed
 * the heart's change by about a third of a second.
 */
export function FavoriteHeaderButtons({
  favorite,
  search,
  share,
}: {
  favorite: FavoriteCatalogTarget;
  search?: HeaderAction;
  share?: HeaderAction;
}) {
  const { isFavorite, toggleFavorite } = useFavorite(favorite.targetKind, favorite.catalogId);

  if (Platform.OS !== 'ios') {
    return (
      <Stack.Screen
        options={{
          headerRight: () => (
            <View className="flex-row items-center">
              {(
                [
                  ['search', search],
                  ['share', share],
                ] as const
              ).map(([icon, action]) =>
                action ? (
                  <TouchableOpacity
                    key={icon}
                    accessibilityLabel={action.label}
                    accessibilityRole="button"
                    hitSlop={8}
                    className="p-2"
                    onPress={action.onPress}
                  >
                    <MaterialIcons name={icon} size={18} color="#93a1b8" />
                  </TouchableOpacity>
                ) : null
              )}
              <FavoriteTargetButton {...favorite} className="p-2" />
            </View>
          ),
        }}
      />
    );
  }

  return (
    <Stack.Toolbar placement="right">
      {search && (
        <Stack.Toolbar.Button
          accessibilityLabel={search.label}
          icon={nativeMenuIcons.search}
          onPress={search.onPress}
        />
      )}
      {share && (
        <Stack.Toolbar.Button
          accessibilityLabel={share.label}
          icon={nativeMenuIcons.share}
          onPress={share.onPress}
        />
      )}
      <Stack.Toolbar.Button
        accessibilityLabel={isFavorite ? 'Remove from My Library' : 'Add to My Library'}
        icon={isFavorite ? 'heart.fill' : 'heart'}
        tintColor={isFavorite ? '#dc2625' : undefined}
        onPress={toggleFavorite}
      />
    </Stack.Toolbar>
  );
}
