import { nativeMenuIcons as icons } from '../menus/native_menu_icons';
import { type SortChoice, SortDirection } from './browse_sort';

export function descending<K extends string>(
  persistenceKey: K,
  title: string,
  image: SortChoice<K>['image']
): SortChoice<K> {
  return { persistenceKey, title, image, sortDirection: SortDirection.Descending };
}

export function dateChoices<K extends string>(key: K): SortChoice<K>[] {
  return [
    descending(key, 'Newest', icons.moveDown),
    {
      persistenceKey: key,
      title: 'Oldest',
      image: icons.moveUp,
      sortDirection: SortDirection.Ascending,
    },
  ];
}
