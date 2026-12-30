import { createElement, type ReactElement } from 'react';
import { expect, it, vi } from 'vitest';
import { NativeMenuView } from './native_menu_view';

const { renderToStaticMarkup } = await vi.importActual<{
  renderToStaticMarkup(element: ReactElement): string;
}>('react-dom/server');

const trigger = vi.hoisted(() => vi.fn().mockReturnValue(null));
vi.mock('react-native', () => ({ Platform: { OS: 'android' }, Pressable: trigger }));
vi.mock('@expo/ui/community/menu', () => ({ MenuView: () => null }));
vi.mock('@react-native-menu/menu', () => ({}));

it('exposes the Android menu button to accessibility services before opening the popup', () => {
  const accessibility = {
    accessibilityRole: 'button',
    accessibilityLabel: 'Sort: Newest',
    accessibilityHint: 'Choose a sort order',
  } as const;

  renderToStaticMarkup(
    createElement(NativeMenuView, { ...accessibility, actions: [{ title: 'Newest' }] })
  );

  expect(trigger.mock.calls[0][0]).toMatchObject({
    ...accessibility,
    accessible: true,
    onPress: expect.any(Function),
  });
});
