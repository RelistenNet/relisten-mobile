import type { ReactNode } from 'react';
import Flex from './flex';
import Plur from './plur';
import { SubtitleRow, SubtitleText } from './row_subtitle';
import RowTitle from './row_title';
import { SourceTrackSucceededIndicator } from './source/source_track_offline_indicator';

export function CatalogRowDetails({
  title,
  shows,
  secondaryCount,
  popularity,
  hasOfflineTracks,
}: {
  title: string | number;
  shows: number | undefined;
  secondaryCount?: ReactNode;
  popularity?: ReactNode;
  hasOfflineTracks?: boolean;
}) {
  return (
    <Flex column>
      <Flex cn="items-center justify-between">
        <RowTitle className="pr-2">{title}</RowTitle>
        {popularity}
      </Flex>
      <SubtitleRow>
        <SubtitleText>
          <Plur word="show" count={shows} />
          {hasOfflineTracks && (
            <>
              &nbsp;
              <SourceTrackSucceededIndicator />
            </>
          )}
        </SubtitleText>
        {secondaryCount && <SubtitleText>{secondaryCount}</SubtitleText>}
      </SubtitleRow>
    </Flex>
  );
}
