// Only the capture build imports this module. The player still loads the
// recording from the catalog. These are the room reads used by the output UI.
import { Platform } from 'react-native';
import type { SonosGroup } from '@/relisten/sonos/sonos_api';
import type { SonosPlayback } from '@/relisten/sonos/sonos_playback';
import type { SonosRoomState } from '@/relisten/sonos/sonos_room_store';
import type { useSonosOutput as readOutput } from '@/relisten/sonos/use_sonos_output';

export * from '@/relisten/sonos/sonos_room_store';

// Android has a full page. Keep the iOS sheet short enough to show AirPlay and Cast.
const names = ['Living Room', 'Kitchen'];
if (Platform.OS === 'android') {
  names.push('Office');
}
const rooms: SonosGroup[] = names.map((name) => ({
  householdId: 'store-demo',
  id: name,
  name,
}));
const [livingRoom, kitchen] = rooms;

function playing(room: SonosGroup, artist: string, title: string): SonosPlayback {
  return {
    handle: room.id,
    groupId: room.id,
    groupName: room.name,
    status: 'active',
    playbackState: 'PLAYBACK_STATE_PLAYING',
    occurrence: {
      itemId: room.id,
      occurrenceId: room.id,
      artist,
      title,
      durationMillis: null,
    },
    positionMillis: null,
    observedAt: null,
    queueVersion: 1,
    repeatMode: null,
    canRepeat: false,
    canRepeatOne: false,
  };
}

const current = playing(livingRoom, 'Grateful Dead', 'Scarlet Begonias');
const other = playing(kitchen, 'Phish', 'Tweezer');

export function useSonosRoomName() {
  return livingRoom.name;
}

export function useSonosRoom(): SonosRoomState {
  return {
    kind: 'active',
    playback: current,
    volume: { volume: 32, muted: false, fixed: false },
  };
}

async function ignoreAction() {
  // The fixture never forwards room actions to a Sonos account.
}

export function useSonosOutput(): ReturnType<typeof readOutput> {
  return {
    connection: { kind: 'linked', groups: rooms, queues: [current, other] },
    hasQueue: true,
    handoff: undefined,
    joining: undefined,
    refresh: ignoreAction,
    connect: ignoreAction,
    join: ignoreAction,
    playOn: ignoreAction,
  };
}
