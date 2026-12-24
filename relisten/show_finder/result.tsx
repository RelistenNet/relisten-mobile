import { TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { ShowRow } from '@/relisten/components/shows_list';
import { RelistenText as Text } from '@/relisten/components/relisten_text';
import { decodeUuidCatalogId } from '@/relisten/api/catalog/identity';
import { ShowLink } from '@/relisten/util/push_show';
import { trackDuration } from '@/relisten/util/duration';
import type { Artist } from '@/relisten/realm/models/artist';
import type { FinderRow } from './use_results';

export function ShowResult({ artist, row }: { artist: Artist; row: FinderRow }) {
  const { fields, item, files } = row;
  const sourceUuid = item.recommended
    ? decodeUuidCatalogId(item.recommended.source_id, 'source')
    : undefined;
  const show = { artist, showUuid: fields.uuid, sourceUuid };
  return (
    <View className="border-b border-relisten-blue-800/70 py-1">
      <ShowLink asChild show={show}>
        <ShowRow fields={fields} popularity={row.popularity} />
      </ShowLink>
      {files.map((file) => {
        const { track, set } = file;
        const title = file.names.join(' / ');
        const label =
          set.name || (set.is_encore ? 'Encore' : set.number ? 'Set ' + set.number : '');
        return (
          <ShowLink
            key={track.id}
            asChild
            show={{ ...show, focusTrackUuid: decodeUuidCatalogId(track.id, 'track') }}
          >
            <TouchableOpacity
              style={{ gap: 8 }}
              className="mx-4 mb-1 min-h-[44px] flex-row items-center  rounded-lg bg-relisten-blue-800/40 px-3 py-2"
            >
              <Text className="text-sm text-relisten-blue-200">#{track.track_position}</Text>
              <View className="flex-1">
                <Text className="font-semibold">{title}</Text>
                {file.shared && <Text className="text-xs text-gray-300">Includes other music</Text>}
              </View>
              <Text className="text-sm text-gray-300">{label}</Text>
              <Text className="font-semibold">
                {track.duration ? trackDuration(track.duration) : '--'}
              </Text>
              <MaterialIcons name="chevron-right" color="#65E2FF" size={18} />
            </TouchableOpacity>
          </ShowLink>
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
