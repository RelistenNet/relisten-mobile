import { createUuidV7 } from '@/relisten/util/uuid_v7';
import type { useRouter } from 'expo-router';

// One destination sheet at a time. Thousands of IDs would overflow a route URL,
// and a restored route must never resurrect a selection after a cold start.
interface PlaylistSelection {
  trackIds: string[];
  isCurrent: () => boolean;
  committed: () => void;
}
let pending: (PlaylistSelection & { id: string }) | undefined;

export function openPlaylistSelection(
  router: ReturnType<typeof useRouter>,
  selection: PlaylistSelection
) {
  const id = createUuidV7();
  pending = { ...selection, id };
  router.push({ pathname: '/relisten/add-to-playlist', params: { selectionId: id } });
  return () => {
    if (pending?.id === id) pending = undefined;
  };
}

export function playlistSelection(id: string) {
  return pending?.id === id && pending.isCurrent() ? pending : undefined;
}
