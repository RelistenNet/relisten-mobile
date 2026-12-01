import {
  SourceTrackOfflineInfo,
  SourceTrackOfflineInfoStatus,
} from '@/relisten/realm/models/source_track_offline_info';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ComponentProps } from 'react';
import { useWindowDimensions, View } from 'react-native';
import colors from 'tailwindcss/colors';

import * as Progress from 'react-native-progress';
import { useObject } from '@/relisten/realm/schema';
import { accessibleControlScale } from '@/relisten/util/accessible_control_scale';

const SIZE = 18;
/**
 * Material Community icons draw their circle in 20 of each 24 units, so a pie
 * at the full size looks bigger than the downloaded icon that replaces it.
 */
const ICON_CIRCLE_SCALE = 20 / 24;

/**
 * The mark for something on this phone: a downloaded track, or a show, artist
 * or playlist with one. It matches the Downloaded mode button in My Library.
 */
export function SourceTrackSucceededIndicator({
  size = 12,
  ...props
}: Omit<ComponentProps<typeof MaterialCommunityIcons>, 'name' | 'color'>) {
  return (
    <MaterialCommunityIcons
      name="arrow-down-circle"
      size={size}
      color={colors.blue['200']}
      accessibilityLabel="Downloaded"
      {...props}
    />
  );
}

/**
 * A running download's pie, re-rendered on its own as `percent` changes. Only
 * this component wakes on each progress tick, not the list that holds it.
 */
function ObservedDownloadPie({
  offlineInfo,
  size,
  color,
}: {
  offlineInfo: SourceTrackOfflineInfo;
  size: number;
  color: string;
}) {
  const live = useObject(SourceTrackOfflineInfo, offlineInfo.sourceTrackUuid, ['percent']);
  return <Progress.Pie size={size} color={color} progress={(live ?? offlineInfo).percent} />;
}

export function SourceTrackOfflineIndicator({
  offlineInfo,
  observeProgress = false,
}: {
  offlineInfo: SourceTrackOfflineInfo | undefined;
  /**
   * Watch download progress here, for a caller whose query leaves `percent`
   * out so its rows don't re-render on every tick (playlists). Other callers
   * watch the whole track, so they already re-render as progress changes and
   * a second listener would add nothing.
   */
  observeProgress?: boolean;
}) {
  const { fontScale } = useWindowDimensions();
  const controlSize = SIZE * accessibleControlScale(fontScale);

  if (!offlineInfo) {
    return <></>;
  }

  let contents = <></>;

  const color = colors.gray['400'] as string;

  switch (offlineInfo.status) {
    case SourceTrackOfflineInfoStatus.UNKNOWN:
      contents = <MaterialCommunityIcons name="download-off" size={controlSize} color={color} />;
      break;
    case SourceTrackOfflineInfoStatus.Queued:
      contents = (
        <MaterialCommunityIcons name="progress-download" size={controlSize} color={color} />
      );
      break;
    case SourceTrackOfflineInfoStatus.Downloading: {
      const pieSize = controlSize * ICON_CIRCLE_SCALE;
      // The box keeps the icons' footprint, so the row doesn't move when the
      // pie turns into the downloaded icon.
      contents = (
        <View
          style={{ width: controlSize, height: controlSize }}
          className="items-center justify-center"
        >
          {observeProgress ? (
            <ObservedDownloadPie offlineInfo={offlineInfo} size={pieSize} color={color} />
          ) : (
            <Progress.Pie size={pieSize} color={color} progress={offlineInfo.percent} />
          )}
        </View>
      );
      break;
    }
    case SourceTrackOfflineInfoStatus.Failed:
      contents = <MaterialCommunityIcons name="download-off" size={controlSize} color={color} />;
      break;
    case SourceTrackOfflineInfoStatus.Succeeded:
      contents = <SourceTrackSucceededIndicator size={controlSize} />;
      break;
  }

  return <View className="pl-2">{contents}</View>;
}
