import { TrackSelectionToolbar } from '@/relisten/components/header_buttons';
import { useHistorySelection } from '@/relisten/history/history_selection';
import { nativeMenuIcons } from '@/relisten/components/menus/native_menu_icons';
import { RefreshContextProvider } from '@/relisten/components/refresh_context';
import { RelistenText } from '@/relisten/components/relisten_text';
import Plur from '@/relisten/components/plur';
import { DisappearingHeaderScreen } from '@/relisten/components/screens/disappearing_title_screen';
import { confirmClearListeningHistory } from '@/relisten/history/confirm_clear_listening_history';
import { ListeningHistoryList } from '@/relisten/history/listening_history_list';
import { usePagedListeningHistory } from '@/relisten/history/use_paged_listening_history';
import { useRealm } from '@/relisten/realm/schema';
import { Link, Stack } from 'expo-router';
import { RelistenButton } from '@/relisten/components/relisten_button';
import { useGroupSegment } from '@/relisten/util/routes';
import { MaterialIcons } from '@expo/vector-icons';
import { View } from 'react-native';

/**
 * The history's title and count, and the way to listening statistics. Both
 * read the play history on this device, so they work signed in or out.
 */
function HistoryHeader({ totalPlayed }: { totalPlayed: number }) {
  const group = useGroupSegment();

  return (
    <View className="flex w-full flex-col items-center gap-1 py-2 pb-6">
      <RelistenText className="w-full text-center text-4xl font-bold text-white">
        My History
      </RelistenText>
      <RelistenText className="text-l w-full text-center italic text-gray-400">
        <Plur word="track" count={totalPlayed} />
        &nbsp;played
      </RelistenText>
      {/* Spacing sits on a wrapper: Link asChild replaces the button's own props. */}
      <View className="pt-4">
        <Link href={{ pathname: `/relisten/tabs/${group}/history/statistics` }} asChild>
          <RelistenButton icon={<MaterialIcons name="bar-chart" size={20} color="white" />}>
            Listening Statistics
          </RelistenButton>
        </Link>
      </View>
    </View>
  );
}

function HistoryToolbar({ disabled, onClear }: { disabled: boolean; onClear: () => void }) {
  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Menu
        accessibilityLabel="Listening history actions"
        disabled={disabled}
        icon={nativeMenuIcons.more}
      >
        <Stack.Toolbar.MenuAction
          destructive
          disabled={disabled}
          icon={nativeMenuIcons.clearHistory}
          onPress={onClear}
        >
          Clear Listening History…
        </Stack.Toolbar.MenuAction>
      </Stack.Toolbar.Menu>
    </Stack.Toolbar>
  );
}

export default function Page() {
  const realm = useRealm();
  const history = usePagedListeningHistory();

  const selecting = useHistorySelection(history.entries);

  return (
    <>
      {selecting.selection ? (
        <TrackSelectionToolbar
          count={selecting.selection.selected.size}
          onCancel={selecting.cancel}
          onAdd={selecting.addToPlaylist}
        />
      ) : (
        <HistoryToolbar
          disabled={history.totalCount === 0}
          onClear={() => confirmClearListeningHistory(realm)}
        />
      )}
      <RefreshContextProvider>
        <DisappearingHeaderScreen
          ScrollableComponent={ListeningHistoryList}
          ListHeaderComponent={<HistoryHeader totalPlayed={history.totalCount} />}
          history={history}
          selection={selecting.selection}
          onStartSelection={selecting.start}
          pullToRefresh
        />
      </RefreshContextProvider>
    </>
  );
}
