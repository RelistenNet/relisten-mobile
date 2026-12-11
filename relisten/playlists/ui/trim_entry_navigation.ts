import type { useRouter } from 'expo-router';

type Router = ReturnType<typeof useRouter>;

/** Opens the trim sheet for a track entry, over the playlist. */
export function openTrimEntry(router: Router, playlistId: string, entryId: string) {
  router.push({ pathname: '/relisten/trim-entry', params: { playlistId, entryId } });
}
