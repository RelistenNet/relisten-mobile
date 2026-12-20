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

export function nameChoices<K extends string>(key: K): SortChoice<K>[] {
  return [
    {
      persistenceKey: key,
      title: 'A–Z',
      image: icons.moveUp,
      sortDirection: SortDirection.Ascending,
    },
    descending(key, 'Z–A', icons.moveDown),
  ];
}

export function nameAndShowChoices<K extends string>(name: K, shows: K) {
  return [nameChoices(name), [descending(shows, 'Most shows', icons.show)]];
}
