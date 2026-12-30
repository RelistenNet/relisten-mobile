const tabs = new Map([
  ['about', '/relisten/tabs/(relisten)/about'],
  ['blog', '/relisten/tabs/(relisten)/blog'],
  ['chat', '/relisten/tabs/(relisten)/about'],
  ['account', '/relisten/tabs/(myLibrary)/account'],
  ['live', '/relisten/tabs/(explore)/live'],
  ['recently-played', '/relisten/tabs/(explore)/live'],
  ['search', '/relisten/tabs/(search)'],
  ['today', '/relisten/tabs/(explore)/today'],
]);

// These web namespaces must never be interpreted as artist slugs. Android
// accepts every relisten.net path, including pages excluded on iOS.
const webOnly = new Set([
  'admin',
  'album-art',
  'api',
  'app',
  'auth',
  'embed',
  'embed-test',
  'embed-track',
  'privacy_policy.html',
]);

export type WebRoute =
  | { kind: 'tab'; href: string }
  | { kind: 'venue'; slug: string }
  | { kind: 'playlist'; playlistId: string; edit: boolean }
  | { kind: 'collection'; slug: string; artists: boolean }
  | {
      kind: 'artist';
      slug: string;
      year?: string;
      detail?: string;
      section?:
        | 'songs'
        | 'venues'
        | 'rated'
        | 'tours'
        | 'recently-added'
        | 'today-in-history'
        | 'playlists';
    }
  | { kind: 'show'; slug: string; date: string; trackSlug?: string }
  | { kind: 'web' };

const web: WebRoute = { kind: 'web' };

function artistSection(slug: string, section: string): WebRoute {
  switch (section) {
    case 'playlists':
    case 'recently-added':
    case 'today-in-history':
    case 'songs':
    case 'venues':
    case 'tours':
      return { kind: 'artist', slug, section };
    case 'top':
      return { kind: 'artist', slug, section: 'rated' };
    default:
      return web;
  }
}

/** Match the public site before trying its ambiguous /slug/year and date routes. */
export function webRoute(path: string[]): WebRoute {
  const [first, second, third, fourth, trackSlug] = path;
  if (first === 'playlists') {
    if (path.length === 1)
      return { kind: 'tab', href: '/relisten/tabs/(explore)/playlists/discover' };
    if (path.length === 2 && second === 'new')
      return { kind: 'tab', href: '/relisten/add-to-playlist' };
    if (
      /^playlist_[0-9a-z]{26}$/.test(second) &&
      (path.length === 2 || (path.length === 3 && (third === 'edit' || third === 'preview')))
    ) {
      return { kind: 'playlist', playlistId: second, edit: third === 'edit' };
    }
    return web;
  }
  const href = tabs.get(first);
  if (href) return path.length === 1 ? { kind: 'tab', href } : web;
  if ((first === 'embed' || first === 'embed-track') && (path.length === 5 || path.length === 6)) {
    const target = webRoute(path.slice(1));
    return target.kind === 'show' ? target : web;
  }
  if (first === 'venues') {
    if (path.length === 1) return { kind: 'tab', href: '/relisten/tabs/(explore)/venues' };
    return path.length === 2 ? { kind: 'venue', slug: second } : web;
  }
  if (webOnly.has(first)) return web;

  if (first === 'collections') {
    if (path.length === 1) return { kind: 'tab', href: '/relisten/tabs/(explore)/collections' };
    if (path.length !== 2 && !(path.length === 3 && third === 'artists')) return web;
    return { kind: 'collection', slug: second, artists: third === 'artists' };
  }

  if (first === 'artists') {
    if (path.length === 4 && (third === 'songs' || third === 'venues' || third === 'tours')) {
      return { kind: 'artist', slug: second, section: third, detail: fourth };
    }
    if (path.length === 4 && third === 'shows' && /^\d{4}-\d{2}-\d{2}$/.test(fourth)) {
      return { kind: 'show', slug: second, date: fourth };
    }
    if (path.length === 2) return { kind: 'artist', slug: second };
    return path.length === 3 ? artistSection(second, third) : web;
  }

  if (path.length === 1) return { kind: 'artist', slug: first };
  if (path.length === 3 && /^\d{4}$/.test(second) && /^\d{1,2}$/.test(third)) {
    return { kind: 'artist', slug: first, year: second };
  }
  if (path.length === 2) {
    if (/^\d{4}$/.test(second)) return { kind: 'artist', slug: first, year: second };
    return artistSection(first, second);
  }
  if (
    (path.length === 4 || path.length === 5) &&
    /^\d{4}$/.test(second) &&
    /^\d{1,2}$/.test(third) &&
    /^\d{1,2}$/.test(fourth)
  ) {
    return {
      kind: 'show',
      slug: first,
      date: `${second}-${third.padStart(2, '0')}-${fourth.padStart(2, '0')}`,
      trackSlug,
    };
  }
  return web;
}
