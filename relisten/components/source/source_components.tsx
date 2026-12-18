import { TouchableOpacity, TouchableOpacityProps, View, Text } from 'react-native';
import { RelistenText } from '@/relisten/components/relisten_text';
import { Link } from 'expo-router';
import React, { PropsWithChildren, ReactNode, useState } from 'react';
import { Source, type Link as SLink } from '@/relisten/realm/models/source';
import { useGroupSegment } from '@/relisten/util/routes';
import dayjs from 'dayjs';
import { openBrowserAsync } from 'expo-web-browser';
import { RelistenLink } from '@/relisten/components/relisten_link';
import { recordingNotes, recordingProvider } from './recording_notes';
import { trackDuration } from '@/relisten/util/duration';
import Plur from '@/relisten/components/plur';

export const SourceProperty: React.FC<
  PropsWithChildren<{ title: string; value?: string; onTitlePress?: () => void }>
> = ({ title, value, children, onTitlePress }) => {
  const titleComponent = (
    <RelistenText className="pb-1 text-sm font-bold text-gray-400">
      {title}
      {onTitlePress && <>&nbsp;›</>}
    </RelistenText>
  );

  return (
    <View className="w-full flex-1 flex-col py-1">
      {onTitlePress ? (
        <TouchableOpacity onPress={onTitlePress} hitSlop={16}>
          {titleComponent}
        </TouchableOpacity>
      ) : (
        titleComponent
      )}
      {value ? (
        <RelistenText className="bg w-full grow" selectable>
          {value}
        </RelistenText>
      ) : (
        <View className="bg w-full grow">{children}</View>
      )}
    </View>
  );
};

function RecordingReviews({ source }: { source: Source }) {
  const groupSegment = useGroupSegment();
  if (!source.reviewCount && !source.avgRating) return null;

  const isPhishNet = source
    .links()
    .some((link) => link.for_reviews && link.provider === 'phish.net');
  const rating = (
    <RelistenText className="text-gray-300">
      {isPhishNet && 'Phish.net show \u00b7 '}
      {source.avgRating ? source.humanizedAvgRating() + '\u2605' : null}
      {source.reviewCount > 0 && (
        <RelistenText className="text-relisten-blue-200">
          {source.avgRating ? ' \u00b7 ' : ''}
          <Plur word="review" count={source.reviewCount} /> {'\u203a'}
        </RelistenText>
      )}
    </RelistenText>
  );
  if (!source.reviewCount) return rating;

  return (
    <Link
      href={{
        pathname: `/relisten/tabs/${groupSegment}/[artistUuid]/show/[showUuid]/source/[sourceUuid]/reviews`,
        params: {
          artistUuid: source.artistUuid,
          showUuid: source.showUuid,
          sourceUuid: source.uuid,
        },
      }}
      asChild
    >
      <TouchableOpacity accessibilityRole="link" className="min-h-[44px] justify-center self-start">
        {rating}
      </TouchableOpacity>
    </Link>
  );
}

function Excerpt({ text }: { text: string }) {
  return (
    <RelistenText numberOfLines={7} style={{ lineHeight: 20 }}>
      {text.split('\n').map((line, index) => {
        const label = line.match(
          /^(source:|location:|transfer:|lineage:|taper:|recorded by|recorded and transferred by|transferred by)/i
        )?.[0];
        return (
          <Text key={index}>
            {index > 0 && '\n'}
            {label && <Text style={{ fontWeight: '600' }}>{label}</Text>}
            {line.slice(label?.length ?? 0)}
          </Text>
        );
      })}
    </RelistenText>
  );
}

export function SourceSummary({
  source,
  indicators,
  children,
}: PropsWithChildren<{ source: Source; indicators?: ReactNode }>) {
  const [expanded, setExpanded] = useState(false);
  const { url, name, isArchive, identifier } = recordingProvider(
    source.links(),
    source.upstreamIdentifier
  );
  const notes = recordingNotes(source, isArchive);
  const noteText = expanded ? notes?.text : notes?.preview;
  const toggleNotes = notes && (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${expanded ? 'Collapse' : 'Read full'} ${notes.label.toLowerCase()} for ${identifier || name || 'this tape'}`}
      accessibilityState={{ expanded }}
      className="min-h-[44px] justify-center"
      onPress={() => setExpanded(!expanded)}
    >
      <RelistenText className="font-semibold text-relisten-blue-200">
        {expanded ? 'Show less \u2212' : notes.preview ? 'Full text +' : 'View notes +'}
      </RelistenText>
    </TouchableOpacity>
  );
  const trackCount = source.sourceSets.reduce((total, set) => total + set.sourceTracks.length, 0);
  const fields = [
    ['Taper', source.taper],
    ['Transfer', source.transferrer],
    ['Source', source.source],
    ['Lineage', source.lineage],
  ] as const;

  return (
    <View className="w-full py-1">
      <View className="flex-row flex-wrap items-center justify-between" style={{ columnGap: 8 }}>
        <View className="flex-row flex-wrap items-center" style={{ columnGap: 8 }}>
          {url ? (
            <TouchableOpacity
              accessibilityRole="link"
              accessibilityLabel={[`View on ${name}`, identifier].filter(Boolean).join(', ')}
              onPress={() => openBrowserAsync(url)}
              className="min-h-[44px] justify-center"
            >
              <RelistenText className="text-xl font-bold text-relisten-blue-200">
                {name} {'\u2197'}
              </RelistenText>
            </TouchableOpacity>
          ) : (
            <RelistenText className="py-3 text-lg font-semibold">Recording</RelistenText>
          )}
          {source.isSoundboard && (
            <RelistenText accessibilityLabel="Soundboard" className="font-bold text-amber-200">
              SBD
            </RelistenText>
          )}
          {indicators}
        </View>
        <RelistenText className="text-gray-300">
          {source.duration ? trackDuration(source.duration) + ' \u00b7 ' : null}
          <Plur word="track" count={trackCount} />
        </RelistenText>
      </View>
      {!!identifier && (
        <RelistenText selectable className="pb-2 font-ui-monospace text-sm text-gray-300">
          {identifier}
        </RelistenText>
      )}
      {fields.map(([label, value]) =>
        value ? (
          <RelistenText key={label} className="pb-1" selectable>
            <RelistenText className="font-bold">{label} </RelistenText>
            {value}
          </RelistenText>
        ) : null
      )}
      {notes && !!noteText && (
        <View className="py-1">
          <View className="flex-row flex-wrap items-center justify-between">
            <RelistenText className="pb-1 font-semibold text-gray-300">
              {notes.label}
              {!expanded && notes.preview !== notes.text ? ' \u00b7 excerpt' : ''}
            </RelistenText>
            {expanded && toggleNotes}
          </View>
          {expanded ? (
            <RelistenText selectable>{noteText}</RelistenText>
          ) : (
            <Excerpt text={noteText} />
          )}
        </View>
      )}
      <View className="flex-row flex-wrap items-center justify-between" style={{ columnGap: 12 }}>
        <RecordingReviews source={source} />
        <RelistenText className="py-1 text-xs text-gray-400">
          Updated {dayjs(source.updatedAt).format('YYYY-MM-DD')}
        </RelistenText>
      </View>
      <View className="flex-row flex-wrap items-center justify-between" style={{ columnGap: 16 }}>
        {toggleNotes}
        {children}
      </View>
    </View>
  );
}

export const SourceFooter: React.FC<{ source: Source }> = ({ source }) => {
  const { identifier } = recordingProvider(source.links(), source.upstreamIdentifier);
  return (
    <View className="px-4 py-4">
      <RelistenText className="text-l py-1 text-gray-400">
        Source last updated: {dayjs(source.updatedAt).format('YYYY-MM-DD')}
      </RelistenText>
      {!!identifier && (
        <RelistenText className="text-l py-1 text-gray-400" selectable>
          Identifier: {identifier}
        </RelistenText>
      )}
      {source.links().map((l) => (
        <SourceLink
          key={`${l.upstream_source_id ?? l.provider ?? 'source'}:${l.url}`}
          className="py-1"
          link={l}
        />
      ))}
    </View>
  );
};
export const SourceLink = ({ link, ...props }: { link: SLink } & TouchableOpacityProps) => {
  return (
    <TouchableOpacity onPress={() => openBrowserAsync(link.url)} {...props}>
      <RelistenLink className="text-l font-bold text-gray-400">{link.label}</RelistenLink>
    </TouchableOpacity>
  );
};
