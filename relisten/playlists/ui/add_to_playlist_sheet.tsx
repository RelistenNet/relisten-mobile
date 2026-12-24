import { trackDuration } from '@/relisten/util/duration';
import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import plur from 'plur';
import { useMemo, useState, useRef, useLayoutEffect } from 'react';
import { Alert, FlatList, Platform, Switch, TextInput, TouchableOpacity, View } from 'react-native';
import Realm from 'realm';
import { ItemSeparator } from '@/relisten/components/item_separator';
import { RelistenText } from '@/relisten/components/relisten_text';
import { Playlist } from '@/relisten/realm/models/playlists/playlist';
import type { SourceTrack } from '@/relisten/realm/models/source_track';
import { useRealm } from '@/relisten/realm/schema';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { addTracks, keepWithAbove } from '@/relisten/playlists/playlist_actions';
import { orderedGroups } from '@/relisten/playlists/playlist_operations';
import {
  withoutTracks,
  decodePlaylistTracks,
  trackIdOf,
  type TrackToAdd,
} from '@/relisten/playlists/track_groups';
import {
  artistLine,
  duplicateTracksMessage,
  playlistSizeLine,
} from '@/relisten/playlists/playlist_format';
import {
  sourceTrackFor,
  useEditablePlaylists,
  usePlaylistSummary,
} from '@/relisten/playlists/playlist_hooks';
import {
  createPlaylist,
  PLAYLIST_LIMITS,
  PlaylistLimitError,
  deletePlaylistPermanently,
  readPlaylistSnapshot,
} from '@/relisten/playlists/playlist_repository';
import { playlistSelection } from './playlist_selection';
import { isEditablePlaylist } from '@/relisten/playlists/playlist_search_add';
import { openPlaylist, showPlaylist } from '@/relisten/playlists/ui/playlist_navigation';
import { usePlayerPresentation } from '@/relisten/player/ui/player_presentation';
import { showToast } from '@/relisten/components/toast';
import { undoAction } from '@/relisten/playlists/ui/playlist_toast';
import { playlistActionEvent, sharedStatsigClient } from '@/relisten/events';

/** "Add 3 tracks to" sheet. With no tracks it only creates a new playlist. */
export default function AddToPlaylistSheet() {
  const realm = useRealm();
  const router = useRouter();
  const params = useLocalSearchParams<{
    tracks?: string;
    linkable?: string;
    selectionId?: string;
  }>();
  const [selection] = useState(() =>
    params.selectionId ? playlistSelection(params.selectionId) : undefined
  );
  const tracks = useMemo<TrackToAdd[]>(
    () => selection?.trackIds ?? decodePlaylistTracks(params.tracks ?? ''),
    [params.tracks, selection]
  );
  const closed = useRef(false);
  useLayoutEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  function ready() {
    if (closed.current) return false;
    if (params.selectionId && (!selection || playlistSelection(params.selectionId) !== selection)) {
      Alert.alert('Selection expired', 'Review your tracks in Show Finder and try again.');
      closed.current = true;
      router.back();
      return false;
    }
    return true;
  }
  function finish() {
    closed.current = true;
    selection?.committed();
    router.back();
  }
  const trackIds = useMemo(() => tracks.map(trackIdOf), [tracks]);
  const startMs =
    tracks.length === 1 && typeof tracks[0] !== 'string' ? tracks[0].startMs : undefined;
  const linkable =
    params.linkable === '1' && tracks.length > 1 && tracks.every((t) => typeof t === 'string');
  const [linkBackToBack, setLinkBackToBack] = useState(true);
  const groups = useMemo(
    () =>
      linkable && linkBackToBack ? backToBackRuns(realm, trackIds) : tracks.map((track) => [track]),
    [linkBackToBack, linkable, realm, trackIds, tracks]
  );
  const playlists = useEditablePlaylists();
  const presentation = usePlayerPresentation();
  const fullPlayer = {
    isOpen: presentation.isPresentationActive,
    close: presentation.closePlayer,
  };
  const [naming, setNaming] = useState(trackIds.length === 0);
  // An iOS form sheet lays its content out under the native header, not below
  // it. Android opens this screen full screen, below an opaque header.
  const sheetHeaderHeight = useHeaderHeight();
  const headerHeight = Platform.OS === 'ios' ? sheetHeaderHeight : 0;

  /**
   * Adds the tracks, first asking when some are already on the playlist: add
   * them again, add only the new ones, or cancel.
   */
  const addToExisting = (playlist: Playlist) => {
    if (!ready() || !playlist.isValid()) return;
    const onPlaylist = playlistTrackIds(realm, playlist.playlistId);
    const duplicates = trackIds.filter((trackId) => onPlaylist.has(trackId));
    if (duplicates.length === 0) {
      addGroups(playlist, groups);
      return;
    }

    const newGroups = withoutTracks(groups, onPlaylist);
    Alert.alert(
      `Already on ${playlist.name}`,
      duplicateTracksMessage(
        duplicates.length,
        trackIds.length,
        sourceTrackFor(realm, duplicates[0])?.title
      ),
      [
        { text: 'Cancel', style: 'cancel' },
        ...(newGroups.length > 0
          ? [{ text: 'Add Only New Tracks', onPress: () => addGroups(playlist, newGroups) }]
          : []),
        { text: 'Add Anyway', onPress: () => addGroups(playlist, groups) },
      ]
    );
  };

  const addGroups = (playlist: Playlist, groupsToAdd: TrackToAdd[][]) => {
    if (!ready()) return;
    if (!playlist.isValid() || !isEditablePlaylist(realm, playlist.playlistId)) {
      Alert.alert('Choose another playlist', 'You can no longer edit this playlist.');
      return;
    }
    const { playlistId, name, entryCount } = playlist;
    const addedCount = groupsToAdd.flat().length;
    try {
      if (!addTracks(realm, playlistId, groupsToAdd)) {
        Alert.alert('This playlist is no longer available.');
        return;
      }
    } catch (error) {
      if (error instanceof PlaylistLimitError) {
        Alert.alert(error.message);
        return;
      }
      // Undo registration follows the Realm transaction. Don't offer a second
      // append if the transaction committed before an error was reported.
      if (playlist.isValid() && playlist.entryCount > entryCount) {
        finish();
        Alert.alert('Check the playlist before adding again', 'The playlist changed while saving.');
        return;
      }
      Alert.alert('Couldn’t add to playlist.');
      return;
    }
    finish();
    sharedStatsigClient().logEvent(playlistActionEvent('add', addedCount));

    const segueEntry = addedCount === 1 ? segueSuggestion(realm, playlistId) : undefined;
    showToast(`Added ${addedLabel(realm, groupsToAdd)} to ${name}`, {
      actions: [
        undoAction(realm, playlistId),
        segueEntry
          ? {
              label: `Link to ${segueEntry.previousTitle}`,
              onPress: () =>
                keepWithAbove(realm, playlistId, segueEntry.entryId, segueEntry.previousEntryId),
            }
          : { label: 'Open', onPress: () => showPlaylist(router, playlistId, fullPlayer) },
      ],
    });
  };

  const create = (name: string) => {
    if (!ready()) return;
    let playlist: Playlist;
    try {
      playlist = createPlaylist(realm, name, groups);
    } catch (error) {
      // The form stays open; an alert, since the sheet covers the toast.
      Alert.alert(
        error instanceof PlaylistLimitError ? error.message : 'Couldn’t create the playlist.'
      );
      return;
    }
    const { playlistId } = playlist;
    finish();
    sharedStatsigClient().logEvent(playlistActionEvent('create', trackIds.length));

    if (trackIds.length === 0) {
      openPlaylist(router, playlistId);
      return;
    }
    showToast(`Added ${addedLabel(realm, groups)} to ${playlist.name}`, {
      actions: [
        {
          label: 'Undo',
          onPress: () => {
            if (!deletePlaylistPermanently(realm, playlistId)) {
              showToast('It’s already saved to your account. Delete it from the playlist’s menu.', {
                tone: 'warning',
              });
            }
          },
        },
        { label: 'Open', onPress: () => showPlaylist(router, playlistId, fullPlayer) },
      ],
    });
  };

  if (params.selectionId && !selection)
    return (
      <View className="flex-1 bg-relisten-blue-900 p-5" style={{ paddingTop: headerHeight + 16 }}>
        <Stack.Screen options={{ title: 'Selection expired' }} />
        <SheetToolbar onCancel={() => router.back()} />
        <RelistenText>Return to Show Finder to review your tracks again.</RelistenText>
      </View>
    );

  if (naming) {
    return (
      <NewPlaylistForm
        topInset={headerHeight}
        defaultName={defaultPlaylistName(realm, trackIds)}
        onCancel={() => (trackIds.length === 0 ? router.back() : setNaming(false))}
        onCreate={create}
      />
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: startMs
            ? `Add clip from ${trackDuration(startMs / 1000)} to…`
            : `Add ${countLabel(trackIds.length)} to…`,
        }}
      />
      <SheetToolbar onCancel={() => router.back()} />
      <FlatList
        style={{ flex: 1, backgroundColor: RelistenBlue[900] }}
        contentContainerStyle={{ paddingTop: headerHeight }}
        data={playlists}
        keyExtractor={(p) => p.playlistId}
        ItemSeparatorComponent={ItemSeparator}
        ListHeaderComponent={
          <>
            {linkable && (
              <>
                <View className="min-h-[56px] flex-row items-center px-4 py-2">
                  <View className="flex-1 pr-3">
                    <RelistenText className="text-lg">Link back-to-back tracks</RelistenText>
                    <RelistenText className="text-sm text-gray-400">
                      Segues stay together and in order when shuffled.
                    </RelistenText>
                  </View>
                  <Switch
                    accessibilityLabel="Link back-to-back tracks"
                    onValueChange={setLinkBackToBack}
                    value={linkBackToBack}
                  />
                </View>
                <ItemSeparator />
              </>
            )}
            <TouchableOpacity
              accessibilityRole="button"
              className="min-h-[52px] flex-row items-center px-4"
              onPress={() => setNaming(true)}
            >
              <RelistenText className="text-lg font-semibold text-relisten-blue-400">
                + New Playlist
              </RelistenText>
            </TouchableOpacity>
            <ItemSeparator />
          </>
        }
        renderItem={({ item }) => (
          <PickerRow playlist={item} trackIds={trackIds} onPress={() => addToExisting(item)} />
        )}
      />
    </>
  );
}

/** The sheet's native header buttons: close on the left, and Create when naming. */
function SheetToolbar({ onCancel, onCreate }: { onCancel: () => void; onCreate?: () => void }) {
  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          accessibilityLabel="Cancel"
          icon={nativeMenuIcons.close}
          onPress={onCancel}
        />
      </Stack.Toolbar>
      {onCreate && (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            accessibilityLabel="Create"
            icon={nativeMenuIcons.done}
            variant="done"
            onPress={onCreate}
          />
        </Stack.Toolbar>
      )}
    </>
  );
}

function PickerRow({
  playlist,
  trackIds,
  onPress,
}: {
  playlist: Playlist;
  trackIds: string[];
  onPress: () => void;
}) {
  const summary = usePlaylistSummary(playlist);
  const alreadyAdded = trackIds.length > 0 && trackIds.every((id) => summary.trackIds.has(id));

  const detail = [
    playlistSizeLine(playlist.entryCount, summary.durationSeconds),
    alreadyAdded ? 'Already added' : artistLine(summary.artistNames),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${playlist.name}, ${detail}`}
      className="min-h-[56px] justify-center px-4 py-3"
      onPress={onPress}
    >
      <RelistenText className="text-lg font-semibold" numberOfLines={2}>
        {playlist.name}
      </RelistenText>
      <RelistenText className="text-sm text-gray-400" numberOfLines={2}>
        {detail}
      </RelistenText>
    </TouchableOpacity>
  );
}

function NewPlaylistForm({
  topInset,
  defaultName,
  onCancel,
  onCreate,
}: {
  topInset: number;
  defaultName: string;
  onCancel: () => void;
  onCreate: (name: string) => void;
}) {
  // The suggested name is a placeholder rather than a prefilled value, so typing
  // replaces it and leaving the field empty still creates a well-named playlist.
  const [name, setName] = useState('');
  const finalName = name.trim() || defaultName;
  const submit = () => finalName.length > 0 && onCreate(finalName);

  return (
    <View className="flex-1 bg-relisten-blue-900 px-4" style={{ paddingTop: topInset + 16 }}>
      <Stack.Screen options={{ title: 'New Playlist' }} />
      <SheetToolbar onCancel={onCancel} onCreate={submit} />
      <TextInput
        accessibilityLabel="Playlist name"
        autoFocus
        className="rounded-lg bg-relisten-blue-800 px-4 py-3 text-lg text-white"
        maxLength={PLAYLIST_LIMITS.nameLength}
        onChangeText={setName}
        onSubmitEditing={submit}
        placeholder={defaultName || 'Road trip jams'}
        placeholderTextColor="#9ca3af"
        returnKeyType="done"
        value={name}
      />
    </View>
  );
}

/** The tracks already on a playlist, to warn before adding one again. */
function playlistTrackIds(realm: Realm, playlistId: string): Set<string> {
  const trackIds = new Set<string>();
  for (const entry of readPlaylistSnapshot(realm, playlistId).entries.values()) {
    if (entry.trackId) {
      trackIds.add(entry.trackId);
    }
  }
  return trackIds;
}

function countLabel(count: number) {
  return `${count} ${plur('track', count)}`;
}

/**
 * Splits tracks into runs that play back to back in one recording, such as
 * Scarlet Begonias into Fire on the Mountain. Each run becomes one link.
 */
function backToBackRuns(realm: Realm, trackIds: string[]): string[][] {
  const runs: string[][] = [];
  let previous: SourceTrack | null = null;

  for (const trackId of trackIds) {
    const track = sourceTrackFor(realm, trackId);
    if (track && previous && playsRightAfter(previous, track)) {
      runs[runs.length - 1].push(trackId);
    } else {
      runs.push([trackId]);
    }
    previous = track;
  }

  return runs;
}

/** Whether `next` is the track that follows `previous` in the same recording. */
function playsRightAfter(previous: SourceTrack, next: SourceTrack): boolean {
  return (
    next.sourceUuid === previous.sourceUuid && next.trackPosition === previous.trackPosition + 1
  );
}

/** Names what was added: a title, a linked pair, or a count with its show. */
function addedLabel(realm: Realm, groups: TrackToAdd[][]): string {
  const trackIds = groups.flat().map(trackIdOf);
  const tracks = trackIds.map((trackId) => sourceTrackFor(realm, trackId));
  const titles = tracks.map((track) => track?.title);

  if (trackIds.length === 1 && titles[0]) {
    return `“${titles[0]}”`;
  }
  if (trackIds.length === 2 && titles[0] && titles[1]) {
    return groups.length === 1
      ? `“${titles[0]} → ${titles[1]}”`
      : `“${titles[0]}” and “${titles[1]}”`;
  }

  // Compared by show, since two shows can share a date.
  const shows = new Set(tracks.map((track) => track?.show.uuid));
  const firstShow = tracks[0]?.show;
  return shows.size === 1 && firstShow
    ? `${countLabel(trackIds.length)} from ${firstShow.displayDate}`
    : countLabel(trackIds.length);
}

/** Names a new playlist after the show its first track came from, e.g. "Grateful Dead 1977-05-08". */
function defaultPlaylistName(realm: Realm, trackIds: string[]): string {
  const track = trackIds[0] ? sourceTrackFor(realm, trackIds[0]) : null;
  return track ? `${track.artist.name} ${track.show.displayDate}` : '';
}

/**
 * When a single added track directly follows the playlist's previous last track
 * in the same recording (Fire on the Mountain after Scarlet Begonias), offer to
 * link them. That saves a segue without needing Select Tracks.
 */
function segueSuggestion(realm: Realm, playlistId: string) {
  const groups = orderedGroups(readPlaylistSnapshot(realm, playlistId));
  const added = groups[groups.length - 1];
  const previous = groups[groups.length - 2];
  // The previous group must end with a track: a text-only group, or one ending
  // in a text block, has no track for the new one to follow.
  const addedEntry = added?.entries.length === 1 ? added.entries[0] : undefined;
  const previousEntry = previous?.entries[previous.entries.length - 1];
  if (!addedEntry?.trackId || !previousEntry?.trackId) {
    return undefined;
  }

  const addedTrack = sourceTrackFor(realm, addedEntry.trackId);
  const previousTrack = sourceTrackFor(realm, previousEntry.trackId);
  if (!addedTrack || !previousTrack || !playsRightAfter(previousTrack, addedTrack)) {
    return undefined;
  }
  return {
    entryId: addedEntry.entryId,
    previousEntryId: previousEntry.entryId,
    previousTitle: previousTrack.title,
  };
}
