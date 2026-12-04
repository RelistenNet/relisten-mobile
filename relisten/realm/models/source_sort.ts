import type Realm from 'realm';
import { firstBy } from 'thenby';
import type { LibraryIndex } from '@/relisten/realm/library_index';
import type { Source } from './source';

// Phish's own phish.in tapes play before Archive tapes of the same show.
const PREFERRED_PROVIDER = 'phish.in';

// our magic live music sort, taken from relisten-web
// gives precedence to favorites -> phish.in -> soundboards -> charlie miller/peter costello -> etree ids -> avg weighted rating
// https://github.com/RelistenNet/relisten-web/blob/69e05607c0a0699b5ccb0b3711a3ec17faf3a855/src/redux/modules/tapes.js#L63
export const sortSources = (
  sources: Realm.Results<Source>,
  libraryIndex?: Pick<LibraryIndex, 'sourceHasOfflineTracks' | 'isFavorite'>
) => {
  const sortedSources = sources
    ? Array.from(sources).sort(
        firstBy(
          // sort first if favorited or downloaded
          (source: Source) =>
            !!libraryIndex?.isFavorite('source', source.uuid) ||
            source.hasOfflineTracks(libraryIndex),
          'desc'
        )
          .thenBy(
            (t: Source) => t.links().some((link) => link.provider === PREFERRED_PROVIDER),
            'desc'
          )
          .thenBy((t: Source) => t.isSoundboard, 'desc')
          // Charlie for GD, Pete for JRAD
          .thenBy(
            (t: Source) =>
              /(charlie miller)|(peter costello)/i.test(
                [t.taper, t.transferrer, t.source].join('')
              ),
            'desc'
          )
          .thenBy((t) => t.avgRatingWeighted, 'desc')
      )
    : [];

  return sortedSources;
};
