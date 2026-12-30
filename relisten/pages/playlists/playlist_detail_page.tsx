import { RelistenTextInput } from '@/relisten/components/relisten_text_input';
import { hasCrossfadeTransition } from '@/relisten/playlists/playlist_ranges';
import { DEFAULT_CROSSFADE_MS } from '@/relisten/playlists/sync/playlist_wire';
import { hasPublicPlaylistAudience } from '@/relisten/playlists/playlist_audience';
import { usePublicPlaylistAudience } from '@/relisten/playlists/ui/playlist_audience';
import { MaterialIcons } from '@expo/vector-icons';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Realm from 'realm';
import { Platform, Pressable, type TextInputInstance, View } from 'react-native';
import { AndroidBackHandler, textToolbarButtonProps } from '@/relisten/components/header_buttons';
import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { RelistenText } from '@/relisten/components/relisten_text';
import { useRealm } from '@/relisten/realm/schema';
import type { Playlist } from '@/relisten/realm/models/playlists/playlist';
import {
  usePlaylist,
  usePlaylistGroups,
  usePlaylistLayout,
} from '@/relisten/playlists/playlist_hooks';
import { usePlaylistHydration } from '@/relisten/playlists/playlist_hydration';
import { useLinkedPlaylistMoment } from '@/relisten/playlists/linked_playlist_moment';
import {
  duplicatePlaylist,
  PLAYLIST_LIMITS,
  PlaylistLimitError,
  updatePlaylistDetails,
} from '@/relisten/playlists/playlist_repository';
import { GuideLimitError } from '@/relisten/playlists/guide/guide_text';
import { needsSnapshot } from '@/relisten/playlists/sync/playlist_sync_state';
import { PlaylistEditList } from '@/relisten/playlists/ui/playlist_edit_list';
import { openGuideTextEditor } from '@/relisten/playlists/guide/guide_text_navigation';
import { usePlaylistLifecycle } from '@/relisten/playlists/ui/playlist_lifecycle';
import {
  notLoadedText,
  PlaylistReadingList,
  usePlaylistSearch,
  PlaylistViewHeader,
} from '@/relisten/playlists/ui/playlist_reading_view';
import { openAddTracks, openPlaylist } from '@/relisten/playlists/ui/playlist_navigation';
import type { PlaylistScrollAnchor } from '@/relisten/playlists/ui/playlist_rows';
import { usePlaylistShareActions } from '@/relisten/playlists/ui/playlist_share_actions';
import { showToast } from '@/relisten/components/toast';
import { PlaylistSyncNotice } from '@/relisten/playlists/ui/playlist_sync_notice';
import { FollowedPlaylistView } from '@/relisten/pages/playlists/followed_playlist_view';
import { usePlaylistSyncService } from '@/relisten/realm/root_services';
import { useFavorite } from '@/relisten/library/favorite_hooks';
import { useShouldMakeNetworkRequests } from '@/relisten/util/netinfo';
import { useRemovePlaylistDownloads } from '@/relisten/playlists/ui/playlist_download_actions';
import { useGroupSegment } from '@/relisten/util/routes';

export default function PlaylistDetailPage() {
  const { playlistId, edit } = useLocalSearchParams<{ playlistId: string; edit?: string }>();
  const realm = useRealm();
  const router = useRouter();
  const online = useShouldMakeNetworkRequests();
  const playlist = usePlaylist(playlistId);
  const allGroups = usePlaylistGroups(playlistId);
  const layout = usePlaylistLayout(allGroups);
  const downloads = useRemovePlaylistDownloads(allGroups);
  // What the name and description held when editing began; null when not editing.
  const [initialDraft, setInitialDraft] = useState<Draft | null>(null);
  // Sync can deliver the owner copy after the link opens. Consume the edit
  // request once so a later sync doesn't reopen the editor after Done.
  const pendingEdit = useRef(edit === '1');
  useEffect(() => {
    if (!pendingEdit.current || !playlist) return;
    pendingEdit.current = false;
    if (playlist.access === 'owner' && !playlist.deletedAt) {
      setInitialDraft({ name: playlist.name, description: playlist.description ?? '' });
    }
  }, [playlist]);
  const editing = initialDraft !== null;
  // The fields the listener changed from `initialDraft`, saved on Done or on
  // leaving the screen. Only changed fields are saved, so an untouched field
  // never undoes another device's edit. The inputs are uncontrolled and this
  // is a ref, so typing doesn't re-render the page.
  const changedDetails = useRef<Partial<Draft>>({});
  const [downloadedOnly, setDownloadedOnly] = useState(false);
  // The row at the top of whichever list shows, so switching between reading
  // and editing keeps the listener's place. Both lists report it as scrolls
  // settle; `openAt` is the place the list being switched to opens.
  const topRow = useRef<PlaylistScrollAnchor | null>(null);
  const [openAt, setOpenAt] = useState<PlaylistScrollAnchor | null>(null);
  const reportTopRow = (anchor: PlaylistScrollAnchor | null) => {
    topRow.current = anchor;
  };
  const search = usePlaylistSearch();
  const nameInput = useRef<TextInputInstance>(null);
  const [focusName, setFocusName] = useState(false);
  const lifecycle = usePlaylistLifecycle();
  const shareActions = usePlaylistShareActions();
  const syncService = usePlaylistSyncService();
  const groupSegment = useGroupSegment();
  // The heart on your own playlist favorites it; someone else's playlist uses
  // the heart to follow it (FollowedPlaylistView), since following is how a
  // playlist you don't own gets into your library and yours is already there.
  // Until the server adds the `playlist` favorite kind it refuses these, and
  // the refused favorite shows as needing attention in favorites sync.
  const favorite = useFavorite('playlist', playlistId);
  const audience = usePublicPlaylistAudience(
    playlist?.access === 'owner' && hasPublicPlaylistAudience(playlist) ? playlist.publicCode : null
  );

  // A link to a moment in the playlist plays it, unless its rows are hidden or being edited.
  const linkedAnchor = useLinkedPlaylistMoment(
    playlistId,
    allGroups,
    !!playlist && !playlist.deletedAt && !playlist.unavailable && !editing
  );
  // A followed playlist its owner made private keeps its last rows, hidden; don't fetch them.
  usePlaylistHydration(playlistId, playlist?.unavailable ? [] : allGroups, online);
  // Opening the playlist (or coming back to it) checks for other devices' changes.
  useFocusEffect(
    useCallback(() => {
      syncService.checkForChanges(playlistId);
    }, [playlistId, syncService])
  );
  // Leaving the screen mid-edit keeps the name and description changes. Undo
  // history is kept so a toast's Undo still works after navigating away.
  // Leaving also sends this playlist's pending edits rather than waiting.
  useEffect(
    () => () => {
      commitDetails(realm, playlistId, changedDetails);
      syncService.flush();
    },
    [playlistId, realm, syncService]
  );
  if (!playlist || playlist.deletedAt) {
    return (
      <View className="flex-1 items-center bg-relisten-blue-900 px-8 pt-16">
        <Stack.Screen options={{ title: '' }} />
        <RelistenText className="text-center text-gray-400">
          {playlist
            ? 'This playlist was deleted.'
            : 'This playlist is unavailable in your library.'}
        </RelistenText>
      </View>
    );
  }

  if (playlist.access === 'follower') {
    return (
      <FollowedPlaylistView playlist={playlist} groups={allGroups} initialAnchor={linkedAnchor} />
    );
  }

  // The toolbar's actions read only these primitives (and IDs), so its menu
  // isn't rebuilt and re-sent to native on every write to the playlist or
  // every track that loads.
  const name = playlist.name;
  const description = playlist.description ?? '';
  const lastSegmentId = allGroups[allGroups.length - 1]?.segment.segmentId;
  const addTextSection = () =>
    openGuideTextEditor(router, { kind: 'section', playlistId, afterSegmentId: lastSegmentId });
  const deletePlaylist = () => lifecycle.remove(playlistId);
  const addTracks = () => openAddTracks(router, playlistId, groupSegment);
  const makeCopy = () => {
    if (isLoading(playlist)) {
      showToast('Wait for this playlist to load, then copy it.');
      return;
    }
    let copy: Playlist;
    try {
      copy = duplicatePlaylist(realm, playlistId);
    } catch (error) {
      showToast(
        error instanceof PlaylistLimitError || error instanceof GuideLimitError
          ? error.message
          : 'Couldn’t copy this playlist.'
      );
      return;
    }
    openPlaylist(router, copy.playlistId, groupSegment);
    showToast(`Made a copy of ${name}`);
  };
  const startEditing = () => {
    changedDetails.current = {};
    setOpenAt(topRow.current);
    setInitialDraft({ name, description });
  };
  const finishEditing = () => {
    commitDetails(realm, playlistId, changedDetails);
    setOpenAt(topRow.current);
    setInitialDraft(null);
    setFocusName(false);
    syncService.flush();
  };
  const updateDraft = (field: keyof Draft, text: string) => {
    // A field typed back to how it started is no longer an edit.
    if (text === initialDraft?.[field]) {
      delete changedDetails.current[field];
    } else {
      changedDetails.current[field] = text;
    }
  };
  // Rename opens edit mode with the name field focused as it appears.
  const startRename = () => {
    if (editing) {
      nameInput.current?.focus();
      return;
    }
    setFocusName(true);
    changedDetails.current = {};
    // Rename starts at the top, where the name field is.
    topRow.current = null;
    setOpenAt(null);
    setInitialDraft({ name, description });
  };

  return (
    <View className="flex-1 bg-relisten-blue-900">
      {/* Viewing, the name fades into the header as you scroll (DisappearingHeaderScreen
          sets that title view). Editing shows a plain "Editing" instead. */}
      <Stack.Screen
        options={
          editing
            ? {
                title: 'Editing',
                headerTitle: ({ children }) => (
                  <RelistenText className="text-xl font-semibold">{children}</RelistenText>
                ),
              }
            : { title: name }
        }
      />
      {/* Back while editing finishes editing, like Done; edits apply as they're made. */}
      {editing && <AndroidBackHandler onBack={finishEditing} />}
      <Stack.Toolbar placement="right">
        {!editing && (
          <Stack.Toolbar.Button
            accessibilityLabel="Add Tracks"
            icon={nativeMenuIcons.add}
            onPress={addTracks}
          />
        )}
        {!editing && (
          <Stack.Toolbar.Button
            accessibilityLabel="Search this playlist"
            icon={nativeMenuIcons.search}
            onPress={search.open}
          />
        )}
        <Stack.Toolbar.Button
          {...(editing
            ? textToolbarButtonProps('Done', nativeMenuIcons.done)
            : textToolbarButtonProps('Edit', nativeMenuIcons.edit))}
          onPress={editing ? finishEditing : startEditing}
        />
        <Stack.Toolbar.Menu accessibilityLabel="Playlist actions" icon={nativeMenuIcons.more}>
          <Stack.Toolbar.Menu inline>
            <Stack.Toolbar.MenuAction icon={nativeMenuIcons.edit} onPress={startRename}>
              Rename…
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction icon={nativeMenuIcons.add} onPress={addTextSection}>
              Add Text at End…
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction
              icon={nativeMenuIcons.download}
              isOn={downloadedOnly}
              onPress={() => setDownloadedOnly(!downloadedOnly)}
            >
              Show Downloaded Only
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction
              destructive
              disabled={!downloads.canRemove}
              icon={nativeMenuIcons.delete}
              onPress={downloads.confirmRemove}
            >
              {downloads.removing ? 'Removing Downloads…' : 'Remove All Downloads…'}
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.Menu inline>
            <Stack.Toolbar.MenuAction
              icon={nativeMenuIcons.share}
              onPress={() => shareActions.share(playlistId)}
            >
              Share…
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction icon={nativeMenuIcons.copy} onPress={makeCopy}>
              Make a Copy
            </Stack.Toolbar.MenuAction>
            {playlist.published && (
              <Stack.Toolbar.MenuAction
                icon={nativeMenuIcons.lock}
                onPress={() => shareActions.makePrivate(playlistId)}
              >
                Make Private
              </Stack.Toolbar.MenuAction>
            )}
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.Menu inline>
            <Stack.Toolbar.MenuAction
              destructive
              icon={nativeMenuIcons.delete}
              onPress={deletePlaylist}
            >
              Delete Playlist…
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>

      {initialDraft ? (
        <PlaylistEditList
          playlistId={playlistId}
          layout={layout}
          initialAnchor={openAt}
          onTopRowChange={reportTopRow}
          header={
            <EditHeader
              crossfadeMs={
                hasCrossfadeTransition(allGroups)
                  ? (playlist.crossfadeMs ?? DEFAULT_CROSSFADE_MS)
                  : undefined
              }
              onFade={(crossfadeMs) => updatePlaylistDetails(realm, playlistId, { crossfadeMs })}
              initialDraft={initialDraft}
              onChange={updateDraft}
              nameInput={nameInput}
              focusName={focusName}
              onAddText={addTextSection}
              onAddTracks={addTracks}
            />
          }
        />
      ) : (
        <PlaylistReadingList
          playlistId={playlistId}
          groups={allGroups}
          editable
          downloadedOnly={downloadedOnly}
          search={search}
          initialAnchor={openAt ?? linkedAnchor}
          onTopRowChange={reportTopRow}
          emptyText={
            isLoading(playlist)
              ? notLoadedText(online)
              : 'This playlist is empty. Search for songs to add, or use any show’s ••• menu.'
          }
          emptyAction={
            isLoading(playlist) ? undefined : { label: 'Add Tracks', onPress: addTracks }
          }
          header={
            <PlaylistViewHeader
              playlistId={playlistId}
              name={name}
              byline={sharingLine(playlist)}
              description={playlist.description}
              audience={audience}
              hasAudience={hasPublicPlaylistAudience(playlist)}
              trackCount={playlist.entryCount}
              groups={allGroups}
              notice={<PlaylistSyncNotice playlist={playlist} />}
              actions={{
                heart: {
                  label: 'Favorite',
                  isOn: favorite.isFavorite,
                  onPress: favorite.toggleFavorite,
                },
                share: () => shareActions.share(playlistId),
                copy: makeCopy,
              }}
            />
          }
        />
      )}
    </View>
  );
}

/** Saves the changed fields and clears them, so Done and leaving the screen save them once. */
function commitDetails(
  realm: Realm,
  playlistId: string,
  changedDetails: React.RefObject<Partial<Draft>>
) {
  const changed = changedDetails.current;
  if (changed.name === undefined && changed.description === undefined) {
    return;
  }

  changedDetails.current = {};
  updatePlaylistDetails(realm, playlistId, {
    // An emptied name keeps the old one rather than leaving the playlist unnamed.
    name: changed.name?.trim() ? changed.name : undefined,
    description: changed.description,
  });
}

function EditHeader({
  crossfadeMs,
  onFade,
  initialDraft,
  onChange,
  nameInput,
  focusName,
  onAddText,
  onAddTracks,
}: {
  focusName: boolean;
  onAddText: () => void;
  onAddTracks: () => void;
  initialDraft: Draft;
  crossfadeMs?: number;
  onFade: (ms: number) => void;
  onChange: (field: keyof Draft, text: string) => void;
  nameInput: React.RefObject<TextInputInstance | null>;
}) {
  return (
    <View className="px-4 pb-4 pt-2">
      <RelistenTextInput
        ref={nameInput}
        autoFocus={focusName}
        accessibilityLabel="Playlist name"
        className="text-xl font-bold"
        maxLength={PLAYLIST_LIMITS.nameLength}
        defaultValue={initialDraft.name}
        onChangeText={(name) => onChange('name', name)}
        returnKeyType="done"
      />
      <RelistenTextInput
        accessibilityLabel="Description"
        className="mt-2"
        maxLength={PLAYLIST_LIMITS.descriptionLength}
        multiline
        placeholder="Add a description"
        defaultValue={initialDraft.description}
        onChangeText={(description) => onChange('description', description)}
      />
      {Platform.OS === 'ios' && crossfadeMs != null && (
        <View className="mt-4">
          <RelistenText className="mb-2 font-semibold">Crossfade</RelistenText>
          <View className="flex-row rounded-xl bg-relisten-blue-800 p-1">
            {[...new Set([0, 2000, 4000, 8000, crossfadeMs])]
              .sort((a, b) => a - b)
              .map((ms) => {
                const selected = ms === crossfadeMs;
                const label = ms === 0 ? 'Off' : `${ms / 1000}s`;
                return (
                  <Pressable
                    key={ms}
                    onPress={() => onFade(ms)}
                    accessibilityRole="button"
                    accessibilityLabel={`Crossfade ${label}`}
                    accessibilityState={{ selected }}
                    style={{ minHeight: 44 }}
                    className={`flex-1 items-center justify-center rounded-lg ${selected ? 'bg-relisten-blue-600' : ''}`}
                  >
                    <RelistenText className="font-semibold">{label}</RelistenText>
                  </Pressable>
                );
              })}
          </View>
          <RelistenText className="mt-2 text-sm text-gray-400">
            As one track fades out, the next fades in.
          </RelistenText>
        </View>
      )}
      {/* One way in, instead of a control in every gap: new text goes at the end,
          where the list scrolls to and highlights it, and its handle drags it into
          place like a track. */}
      <View className="mt-3 flex-row" style={{ gap: 12 }}>
        <RelistenButton
          className="flex-1"
          icon={<MaterialIcons name="add" size={18} color="white" />}
          onPress={onAddTracks}
        >
          Add Tracks
        </RelistenButton>
        <RelistenButton
          className="flex-1"
          icon={<MaterialIcons name="notes" size={18} color="white" />}
          onPress={onAddText}
        >
          Add Text
        </RelistenButton>
      </View>
    </View>
  );
}

/** An account playlist this device hasn't fetched yet, such as a new copy: its rows are on their way. */
function isLoading(playlist: Playlist) {
  return playlist.serverState === 'synced' && needsSnapshot(playlist) && playlist.entryCount === 0;
}

/** Whether others can see the playlist, under its name. */
function sharingLine(playlist: Playlist) {
  if (playlist.takenDown) {
    return 'Removed from public view';
  }
  return playlist.published ? 'Public' : undefined;
}

interface Draft {
  name: string;
  description: string;
}
