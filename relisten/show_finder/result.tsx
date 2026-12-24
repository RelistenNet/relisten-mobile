import { useRouter } from 'expo-router';
import { sourceHref } from '@/relisten/search/search_routes';
import { useGroupSegment } from '@/relisten/util/routes';
import { TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { ShowRow } from '@/relisten/components/shows_list';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import { Check, type Selection } from './selection';
import { usePushShowRespectingUserSettings } from '@/relisten/util/push_show';
import { trackDuration } from '@/relisten/util/duration';
import type { FinderSort } from '@/relisten/api/catalog/show_finder';
import type { Artist } from '@/relisten/realm/models/artist';
import type { FinderRow } from './use_results';

export function ShowResult({
  artist,
  row,
  selection,
  sort,
}: {
  artist: Artist;
  row: FinderRow;
  selection?: Selection;
  sort?: FinderSort;
}) {
  const { pushShow } = usePushShowRespectingUserSettings();
  const { fields, item, files } = row;
  const rankedSong =
    sort?.by === 'song_plays_30d'
      ? item.matched_songs.find((song) => song.key === sort.key)
      : undefined;
  const plays = rankedSong?.popularity?.windows['30d'].plays;
  const sourceUuid = item.recommended
    ? decodeUuidCatalogId(item.recommended.source_id, 'source')
    : undefined;
  const router = useRouter();
  const tab = useGroupSegment();
  function open(focusTrackUuid?: string) {
    const showUuid = fields.uuid;
    if (!sourceUuid) return pushShow({ artist, showUuid });
    router.push(
      sourceHref(
        tab,
        { artistUuid: artist.uuid, showUuid, sourceUuid },
        { exact: true, focusTrackUuid }
      )
    );
  }
  return (
    <View className="border-b border-relisten-blue-800/70 py-1">
      <ShowRow
        fields={fields}
        popularity={row.popularity}
        isTrendingSort={sort?.by === 'trending'}
        playsWindow={sort?.by === 'plays_30d' ? '30d' : undefined}
        disabled={!!selection && !files.length}
        onPress={() => (selection ? selection.toggle(files) : open())}
      >
        {rankedSong && plays !== undefined && (
          <Text className="pt-1 text-sm text-relisten-blue-200">
            {rankedSong.name} had {plays.toLocaleString()} {plays === 1 ? 'play' : 'plays'} in 30
            days
          </Text>
        )}
        {selection && files.length > 0 && (
          <Text className="pt-1 text-sm font-semibold text-relisten-blue-400">
            {files.every((f) => selection.checked.has(f.track.id))
              ? 'Deselect show'
              : files.some((f) => selection.checked.has(f.track.id))
                ? 'Select remaining'
                : 'Select show'}
          </Text>
        )}
      </ShowRow>
      {files.map((file) => {
        const { track, set } = file;
        const title = file.names.join(' / ');
        const label =
          set.name || (set.is_encore ? 'Encore' : set.number ? 'Set ' + set.number : '');
        return (
          <TouchableOpacity
            key={track.id}
            accessibilityLabel={[
              'Track ' + track.track_position,
              title,
              label,
              track.duration ? trackDuration(track.duration) : '',
              file.shared ? 'Includes other music' : '',
            ]
              .filter(Boolean)
              .join(', ')}
            accessibilityRole={selection ? 'checkbox' : 'button'}
            accessibilityState={
              selection ? { checked: selection.checked.has(track.id) } : undefined
            }
            onPress={() =>
              selection ? selection.toggle([file]) : open(decodeUuidCatalogId(track.id, 'track'))
            }
            style={{ gap: 8 }}
            className="mx-4 mb-1 min-h-[44px] flex-row items-center rounded-lg bg-relisten-blue-800/40 px-3 py-2"
          >
            <Text className="text-sm text-relisten-blue-200">#{track.track_position}</Text>
            <View className="flex-1">
              <Text className="font-semibold">{title}</Text>
              {file.shared && <Text className="text-xs text-gray-300">Includes other music</Text>}
            </View>
            <Text numberOfLines={2} style={{ maxWidth: '28%' }} className="text-sm text-gray-300">
              {label}
            </Text>
            <Text className="font-semibold">
              {track.duration ? trackDuration(track.duration) : '--'}
            </Text>
            {selection ? (
              <Check checked={selection.checked.has(track.id)} />
            ) : (
              <MaterialIcons name="chevron-right" color="#65E2FF" size={18} />
            )}
          </TouchableOpacity>
        );
      })}
      {!item.recommended && item.matched_songs.length > 0 && (
        <View className="px-4 pb-2">
          <Text>{item.matched_songs.map((m) => m.name).join(' / ')}</Text>
          <Text className="text-sm text-gray-300">
            {item.unavailable_reason === 'no_tape_meets_all_bounds'
              ? 'No single recording meets all your filters.'
              : 'No matching recording has playable audio.'}
          </Text>
        </View>
      )}
    </View>
  );
}
