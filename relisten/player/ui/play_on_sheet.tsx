import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { CastButton } from 'react-native-google-cast';
import AirPlayButton from 'react-native-airplay-button';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useAccountScope } from '@/relisten/accounts/account_context';
import { RelistenText } from '@/relisten/components/relisten_text';
import { SectionHeader } from '@/relisten/components/section_header';
import { ItemSeparator } from '@/relisten/components/item_separator';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { useRelistenCastStatus, useShouldRenderCastButton } from '@/relisten/casting/cast_ui';
import { OutputVolumeRow } from '@/relisten/player/ui/output_volume';
import { type PlayerOutput, usePlayerOutput } from '@/relisten/player/ui/player_output_route';
import { groupSonosHouseholds, type SonosGroup } from '@/relisten/sonos/sonos_api';
import { HANDOFF_UNCONFIRMED_MESSAGE } from '@/relisten/sonos/sonos_handoff';
import { isSonosPlaying, type SonosPlayback } from '@/relisten/sonos/sonos_playback';
import { controlledRoom, useSonosRoom } from '@/relisten/sonos/sonos_room_store';
import { sonosSession } from '@/relisten/sonos/sonos_session';
import { localPlaybackLabel } from '@/relisten/sonos/sonos_where_to_play';
import { type SonosHandoffState, useSonosOutput } from '@/relisten/sonos/use_sonos_output';

const ICON_COLOR = 'rgba(255, 255, 255, 0.78)';

/**
 * Where music plays: this phone, a Sonos room, or the system's AirPlay and
 * Chromecast pickers. Sonos rooms are listed here; iOS doesn't let apps list
 * AirPlay devices, and Chromecast keeps its own dialog for now, so those rows
 * open the native pickers.
 */
export default function PlayOnSheet() {
  // An iOS form sheet lays content out under its native header.
  const headerHeight = useHeaderHeight();
  const { generation } = useAccountScope();

  return (
    <>
      <Stack.Screen options={{ title: 'Play On' }} />
      {/* Directly in the sheet, like Add to Playlist: a flex-1 wrapper collapses in a form sheet. */}
      <ScrollView
        style={{ flex: 1, backgroundColor: RelistenBlue[900] }}
        contentContainerStyle={{ paddingTop: Platform.OS === 'ios' ? headerHeight : 0 }}
      >
        <OutputVolumeRow />
        <ThisPhoneRow />
        <SonosSection key={generation} />
        <OtherDevicesSection />
      </ScrollView>
    </>
  );
}

/**
 * This phone, checked while it is where music plays. While this device
 * controls a Sonos room or is moving the queue to one, tapping it keeps or
 * moves playback here, whether or not the room can be reached
 * (`SonosSession.transferToPhone`).
 */
function ThisPhoneRow() {
  const router = useRouter();
  // Covers a handoff started for a new show while a room plays, which never passes through this sheet.
  const output = usePlayerOutput();
  const onOrMovingToSonos = output?.kind === 'sonos';
  return (
    <OutputRow
      icon={<MaterialIcons name="smartphone" size={22} color={ICON_COLOR} />}
      title={localPlaybackLabel()}
      subtitle={thisPhoneSubtitle(output)}
      trailing={
        output ? undefined : <MaterialIcons name="check" size={20} color={RelistenBlue[300]} />
      }
      onPress={
        onOrMovingToSonos
          ? () => {
              void sonosSession.transferToPhone();
              router.back();
            }
          : undefined
      }
    />
  );
}

function SonosSection() {
  const router = useRouter();
  const output = useSonosOutput();
  const { connection, refresh, connect } = output;

  if (connection.kind === 'unavailable') {
    return null;
  }

  const speaker = <MaterialCommunityIcons name="speaker" size={22} color={ICON_COLOR} />;
  let rows: ReactNode;
  switch (connection.kind) {
    case 'loading':
      rows = <OutputRow icon={speaker} title="Looking for Sonos…" trailing={<Spinner />} />;
      break;
    case 'signedOut':
      rows = (
        <OutputRow
          icon={speaker}
          title="Sign In to Use Sonos"
          subtitle="Sonos connects to your Relisten account."
          onPress={() => router.push('/relisten/sign-in')}
        />
      );
      break;
    case 'notLinked':
      rows = (
        <OutputRow
          icon={speaker}
          title="Connect Sonos"
          subtitle="Sign in to Sonos, then come back to Relisten."
          onPress={() => void connect()}
        />
      );
      break;
    case 'error':
      rows = (
        <OutputRow
          icon={speaker}
          title={connection.message}
          subtitle="Tap to try again."
          onPress={() => void refresh()}
        />
      );
      break;
    case 'linked':
      rows =
        connection.groups === undefined ? (
          <OutputRow icon={speaker} title="Looking for rooms…" trailing={<Spinner />} />
        ) : connection.groups.length === 0 ? (
          <OutputRow icon={speaker} title="No Sonos rooms found" />
        ) : (
          <>
            <SonosHouseholds
              groups={connection.groups}
              queues={connection.queues}
              output={output}
            />
            <ItemSeparator />
            {!connection.queues && (
              <>
                <OutputRow
                  icon={speaker}
                  title="Could not check existing playback"
                  subtitle="Tap to try again."
                  onPress={() => void refresh()}
                />
                <ItemSeparator />
              </>
            )}
            <GroupInSonosRow />
          </>
        );
      break;
  }

  return (
    <View>
      <SectionHeader title="Sonos" />
      {rows}
    </View>
  );
}

function SonosHouseholds({
  groups,
  queues,
  output,
}: {
  groups: SonosGroup[];
  queues: SonosPlayback[] | undefined;
  output: ReturnType<typeof useSonosOutput>;
}) {
  const controlled = controlledRoom(useSonosRoom());

  return groupSonosHouseholds(groups).map((rooms, index) => (
    <View key={rooms[0].householdId}>
      {/* Sonos doesn't name households, so a band sets each home's rooms apart. */}
      {index > 0 && <View className="h-3 bg-relisten-blue-800" />}
      {rooms.map((group, roomIndex) => {
        const queue = queues?.find((candidate) => candidate.groupId === group.id);
        const active = queue
          ? queue.handle === controlled?.handle
          : group.id === controlled?.groupId;
        return (
          <View key={group.id}>
            {roomIndex > 0 && <ItemSeparator />}
            <SonosRoomRow
              group={group}
              output={output}
              queue={queue}
              checked={queues !== undefined}
              active={active}
            />
          </View>
        );
      })}
    </View>
  ));
}

/** Joining follows the speaker. Replacing sends this device's queue to it. */
function SonosRoomRow({
  group,
  queue,
  checked,
  active,
  output,
}: {
  group: SonosGroup;
  queue?: SonosPlayback;
  checked: boolean;
  active: boolean;
  output: ReturnType<typeof useSonosOutput>;
}) {
  const { handoff, joining, join, hasQueue, playOn } = output;
  const busy = handoff?.phase === 'connecting' || joining !== undefined;
  const moving = handoff?.groupId === group.id ? handoff : undefined;
  const status = roomStatus(moving, hasQueue, active, queue, joining === group.id);
  const onPress = () => void playOn(group);
  const choose = () => {
    if (queue && !hasQueue) return void join(queue);
    if (!queue && checked) return onPress();
    Alert.alert(
      group.name,
      queue
        ? 'Join to follow the room’s queue on this device, or replace it with your current queue.'
        : 'Could not check existing playback. Playing here may replace a queue in this room.',
      [
        ...(queue ? [{ text: 'Join Existing Playback', onPress: () => void join(queue) }] : []),
        ...(hasQueue
          ? [{ text: 'Replace Room Queue', style: 'destructive' as const, onPress }]
          : []),
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  };
  return (
    <OutputRow
      icon={<MaterialCommunityIcons name="speaker" size={22} color={ICON_COLOR} />}
      title={group.name}
      subtitle={status.text}
      subtitleTone={status.tone}
      trailing={status.trailing}
      onPress={(hasQueue || queue) && !busy && !active ? choose : undefined}
    />
  );
}

const SONOS_APP_URL = 'sonos://';
const SONOS_STORE_URL = Platform.select({
  ios: 'https://apps.apple.com/app/sonos/id1488977981',
  default: 'https://play.google.com/store/apps/details?id=com.sonos.acr2',
});

/**
 * Sonos's control API can play on a room but can't group or ungroup rooms, so
 * this sends people to the Sonos app for that, or to its store page when the
 * app isn't installed.
 */
function GroupInSonosRow() {
  return (
    <OutputRow
      icon={<MaterialCommunityIcons name="speaker-multiple" size={22} color={ICON_COLOR} />}
      title="Group Rooms in Sonos"
      subtitle="Grouping or ungrouping speakers can only be done in the Sonos app."
      trailing={<MaterialIcons name="open-in-new" size={18} color={ICON_COLOR} />}
      onPress={() => {
        Linking.openURL(SONOS_APP_URL).catch(() => Linking.openURL(SONOS_STORE_URL));
      }}
    />
  );
}

function roomStatus(
  handoff: SonosHandoffState | undefined,
  hasQueue: boolean,
  active: boolean,
  queue: SonosPlayback | undefined,
  joining: boolean
): { text?: string; tone?: 'error'; trailing?: ReactNode } {
  if (handoff?.phase === 'connecting') {
    return { text: 'Connecting…', trailing: <CancelConnectingButton /> };
  }
  if (joining) return { text: 'Joining...', trailing: <Spinner /> };
  if (active) {
    return {
      text: queue?.playbackState === 'PLAYBACK_STATE_PAUSED' ? 'Paused' : 'Playing your queue',
      trailing: <MaterialIcons name="check" size={20} color={RelistenBlue[300]} />,
    };
  }
  if (queue) {
    const { artist, title } = queue.occurrence ?? {};
    const track = [artist, title].filter(Boolean).join(' - ');
    return {
      text: [isSonosPlaying(queue) ? 'Playing' : 'Paused', track].filter(Boolean).join(' · '),
      trailing: (
        <RelistenText className="pl-3 font-semibold text-relisten-blue-200">Join</RelistenText>
      ),
    };
  }
  // A cancelled handoff shows nothing: the listener chose the phone.
  const outcome = handoff?.phase === 'done' ? handoff.outcome : undefined;
  if (outcome?.kind === 'refused') {
    return { text: outcome.message, tone: 'error' };
  }
  if (outcome?.kind === 'uncertain') {
    return { text: HANDOFF_UNCONFIRMED_MESSAGE, tone: 'error' };
  }
  return hasQueue ? {} : { text: 'Play something first, then choose a room.' };
}

function OtherDevicesSection() {
  const shouldRenderCastButton = useShouldRenderCastButton();
  const { isCasting, deviceName } = useRelistenCastStatus();

  if (Platform.OS !== 'ios' && !shouldRenderCastButton) {
    return null;
  }

  return (
    <View>
      <SectionHeader title="Other Devices" />
      {Platform.OS === 'ios' && (
        <NativePickerRow
          icon={<MaterialIcons name="airplay" size={22} color={ICON_COLOR} />}
          title="AirPlay & Bluetooth…"
          picker={
            <AirPlayButton
              prioritizesVideoDevices={false}
              tintColor="transparent"
              activeTintColor="transparent"
              style={StyleSheet.absoluteFill}
            />
          }
        />
      )}
      {Platform.OS === 'ios' && shouldRenderCastButton && <ItemSeparator />}
      {shouldRenderCastButton && (
        <NativePickerRow
          icon={
            <MaterialIcons
              name={isCasting ? 'cast-connected' : 'cast'}
              size={22}
              color={ICON_COLOR}
            />
          }
          title="Chromecast…"
          subtitle={isCasting ? `Casting to ${deviceName ?? 'a Cast device'}` : undefined}
          // Kept just above UIKit's hit-test alpha threshold so the native button receives taps.
          picker={<CastButton style={[StyleSheet.absoluteFill, { opacity: 0.02 }]} />}
        />
      )}
    </View>
  );
}

/** A row whose whole area is a native picker button laid over it. */
function NativePickerRow({
  picker,
  ...row
}: {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  picker: ReactNode;
}) {
  return (
    <View>
      <OutputRow {...row} />
      {picker}
    </View>
  );
}

function OutputRow({
  icon,
  title,
  subtitle,
  subtitleTone,
  trailing,
  onPress,
}: {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  subtitleTone?: 'error';
  trailing?: ReactNode;
  onPress?: () => void;
}) {
  const content = (
    <View className="min-h-[56px] flex-row items-center px-4 py-2">
      <View className="w-9">{icon}</View>
      <View className="min-w-0 flex-1">
        <RelistenText className="text-base">{title}</RelistenText>
        {subtitle && (
          <RelistenText
            className={
              subtitleTone === 'error' ? 'text-sm text-[#e5c07b]' : 'text-sm text-gray-400'
            }
          >
            {subtitle}
          </RelistenText>
        )}
      </View>
      {trailing}
    </View>
  );

  return onPress ? (
    <TouchableOpacity accessibilityRole="button" onPress={onPress}>
      {content}
    </TouchableOpacity>
  ) : (
    content
  );
}

/** Where music plays and how to bring it back to this device. */
function thisPhoneSubtitle(output: PlayerOutput | null): string | undefined {
  if (!output) {
    return undefined;
  }
  if (output.kind !== 'sonos') {
    return `Music is playing on ${output.name}`;
  }
  return output.connecting
    ? `Tap to play here instead of ${output.name}`
    : `Tap to move playback from ${output.name}`;
}

/**
 * Stops waiting for a room and keeps playback on this phone. Cancelling
 * while another room is controlled moves playback here too, since the
 * listener chose to leave that room.
 */
function CancelConnectingButton() {
  return (
    <View className="flex-row items-center">
      <Spinner />
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Cancel, and play on this phone"
        className="ml-3 py-2"
        hitSlop={8}
        // Cancelling is choosing this phone: it abandons the handoff and leaves any room.
        onPress={() => void sonosSession.transferToPhone()}
      >
        <RelistenText className="text-base text-relisten-blue-300">Cancel</RelistenText>
      </TouchableOpacity>
    </View>
  );
}

function Spinner() {
  return <ActivityIndicator size="small" color="white" />;
}
