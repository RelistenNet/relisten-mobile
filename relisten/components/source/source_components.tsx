import { Clipboard, TouchableOpacity, View, Text } from 'react-native';
import { RelistenText } from '@/relisten/components/relisten_text';
import { Link } from 'expo-router';
import React, { PropsWithChildren, ReactNode, useState } from 'react';
import { Source } from '@/relisten/realm/models/source';
import { useGroupSegment } from '@/relisten/util/routes';
import dayjs from 'dayjs';
import { openBrowserAsync } from 'expo-web-browser';
import { MaterialIcons } from '@expo/vector-icons';
import { RelistenBlue } from '@/relisten/relisten_blue';
import { showToast } from '@/relisten/components/toast';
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
    .some(
      (link) =>
        (link.for_reviews || link.for_ratings) &&
        (link.provider === 'phish.net' || /^https?:\/\/(?:www\.)?phish\.net\//i.test(link.url))
    );
  const rating = source.avgRating ? source.humanizedAvgRating() : undefined;
  const contents = (
    <>
      {rating && (
        <RelistenText accessibilityLabel={`Rating ${rating}`} className="font-semibold">
          <Text className="text-amber-200">{'\u2605 '}</Text>
          {rating}
        </RelistenText>
      )}
      <View>
        {source.reviewCount > 0 && (
          <RelistenText className="font-bold">
            <Plur word="Review" count={source.reviewCount} />
          </RelistenText>
        )}
        {isPhishNet && (
          <RelistenText className="text-xs text-gray-300">Phish.net show</RelistenText>
        )}
      </View>
    </>
  );
  if (!source.reviewCount) {
    return (
      <View className="flex-row items-center" style={{ gap: 8 }}>
        {contents}
      </View>
    );
  }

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
      <TouchableOpacity
        accessibilityRole="link"
        accessibilityLabel={[
          source.reviewCount === 1 ? '1 review' : `${source.reviewCount} reviews`,
          isPhishNet && 'Phish.net show',
          rating && `Rating ${rating}`,
        ]
          .filter(Boolean)
          .join(', ')}
        className="min-h-[44px] flex-row flex-wrap content-center items-center rounded-md bg-relisten-blue-800 py-1 pl-3 pr-2"
        style={{ columnGap: 10 }}
      >
        {contents}
        <MaterialIcons name="chevron-right" size={19} color="white" accessible={false} />
      </TouchableOpacity>
    </Link>
  );
}

function RecordingField({ label, children }: PropsWithChildren<{ label: string }>) {
  return (
    <View className="flex-row items-baseline pb-1">
      <RelistenText className="w-20 text-sm text-gray-300">{label}</RelistenText>
      <View className="flex-1">{children}</View>
    </View>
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
  const provider = recordingProvider(source.links(), source.upstreamIdentifier);
  const notes = recordingNotes(source, provider.isArchive);

  const toggleNotes = notes && (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${expanded ? 'Collapse' : 'Read full'} ${notes.label.toLowerCase()} for ${provider.identifier || provider.name || 'this tape'}`}
      accessibilityState={{ expanded }}
      className="min-h-[44px] flex-row items-center"
      onPress={() => setExpanded(!expanded)}
    >
      <RelistenText className="font-semibold text-relisten-blue-200">
        {expanded ? 'Show less' : notes.label}
      </RelistenText>
      <MaterialIcons
        name={expanded ? 'expand-less' : 'expand-more'}
        color={RelistenBlue[200]}
        size={20}
      />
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
    <View className="w-full pb-1 pt-3">
      <View className="flex-row flex-wrap items-center justify-between pb-3" style={{ gap: 8 }}>
        <View>
          <View className="flex-row flex-wrap items-center" style={{ columnGap: 8 }}>
            {!!source.duration && (
              <RelistenText className="text-xl font-semibold">
                {trackDuration(source.duration)}
              </RelistenText>
            )}
            {source.isSoundboard && (
              <RelistenText
                accessibilityLabel="Soundboard"
                className="text-sm font-bold text-amber-200"
              >
                SBD
              </RelistenText>
            )}
            {indicators}
          </View>
          <RelistenText className="text-sm text-gray-300">
            <Plur word="track" count={trackCount} />
          </RelistenText>
        </View>
        <RecordingReviews source={source} />
      </View>
      {fields.map(([label, value]) =>
        value ? (
          <RecordingField key={label} label={label}>
            <RelistenText selectable>{value}</RelistenText>
          </RecordingField>
        ) : null
      )}
      {expanded && notes && (
        <View>
          <View className="flex-row flex-wrap items-center justify-between">
            <RelistenText className="font-semibold">{notes.label}</RelistenText>
            {toggleNotes}
          </View>
          <RelistenText selectable>{notes.text}</RelistenText>
        </View>
      )}
      {!expanded &&
        !!notes?.preview &&
        (source.source || source.lineage ? (
          <RecordingField label="Notes">
            <Excerpt text={notes.preview} />
          </RecordingField>
        ) : (
          <Excerpt text={notes.preview} />
        ))}
      <View className="flex-row flex-wrap items-center justify-between" style={{ columnGap: 12 }}>
        <SourceLink {...provider} />
        <RelistenText className="text-xs text-gray-400">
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

function SourceLink({
  url,
  name,
  identifier,
  label,
}: {
  url?: string;
  name?: string;
  identifier?: string;
  label?: string;
}) {
  if (!url) return identifier ? <RelistenText selectable>{identifier}</RelistenText> : null;

  return (
    <TouchableOpacity
      accessibilityRole="link"
      accessibilityLabel={name ? [`View on ${name}`, identifier].filter(Boolean).join(', ') : label}
      accessibilityHint={identifier ? 'Long press to copy the identifier' : undefined}
      onPress={() => openBrowserAsync(url)}
      onLongPress={
        identifier
          ? () => {
              Clipboard.setString(identifier);
              showToast('Identifier copied');
            }
          : undefined
      }
      className="min-h-[44px] justify-center"
    >
      <RelistenText
        className={
          identifier ? 'text-sm text-relisten-blue-200' : 'font-semibold text-relisten-blue-200'
        }
      >
        {label}
        {'\u00a0\u2197'}
      </RelistenText>
    </TouchableOpacity>
  );
}

export const SourceFooter: React.FC<{ source: Source }> = ({ source }) => {
  const provider = recordingProvider(source.links(), source.upstreamIdentifier);
  return (
    <View className="px-4 py-4">
      <RelistenText className="py-1 text-gray-400">
        Source last updated: {dayjs(source.updatedAt).format('YYYY-MM-DD')}
      </RelistenText>
      <SourceLink {...provider} />
      {source
        .links()
        .filter((link) => link.url !== provider.url)
        .map((link) => (
          <SourceLink key={link.url} url={link.url} label={link.label} />
        ))}
    </View>
  );
};
