import { Clipboard, TouchableOpacity, View, Text } from 'react-native';
import { RelistenText } from '@/relisten/components/relisten_text';
import { Link } from 'expo-router';
import React, { PropsWithChildren, ReactNode } from 'react';
import { Source } from '@/relisten/realm/models/source';
import { useGroupSegment } from '@/relisten/util/routes';
import dayjs from 'dayjs';
import { openBrowserAsync } from 'expo-web-browser';
import { showToast } from '@/relisten/components/toast';
import { recordingPreview, recordingProvider, type RecordingKind } from './recording_notes';
import { trackDuration } from '@/relisten/util/duration';
import Plur from '@/relisten/components/plur';
import { DisclosureIndicator } from '@/relisten/components/disclosure_indicator';

function RecordingDisclosure() {
  return (
    <Text className="text-gray-400">
      <DisclosureIndicator />
    </Text>
  );
}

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
          <RelistenText className="font-semibold">
            <Plur word="Review" count={source.reviewCount} />
            <RecordingDisclosure />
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
        className="min-h-[44px] flex-row flex-wrap content-center items-center"
        style={{ columnGap: 8 }}
      >
        {contents}
      </TouchableOpacity>
    </Link>
  );
}

function RecordingField({
  label,
  children,
  stacked,
}: PropsWithChildren<{ label: string; stacked?: boolean }>) {
  return (
    <View className={stacked ? 'py-1' : 'flex-row items-baseline pb-1'}>
      <RelistenText
        className={stacked ? 'pb-1 text-sm text-gray-300' : 'w-20 text-sm text-gray-300'}
      >
        {label}
      </RelistenText>
      {stacked ? children : <View className="flex-1">{children}</View>}
    </View>
  );
}

const recordingLabels = {
  MATRIX: 'Matrix',
  AUD: 'Audience recording',
  SBD: 'Soundboard',
};

function RecordingBadge({ kind }: { kind: RecordingKind }) {
  return (
    <View className="rounded-full bg-white/10 px-2 py-0.5">
      <RelistenText
        accessibilityLabel={recordingLabels[kind]}
        className="text-xs font-semibold text-gray-100"
      >
        {kind}
      </RelistenText>
    </View>
  );
}

export function RecordingText({ text, lineLimit }: { text: string; lineLimit?: number }) {
  const excerpt = !!lineLimit;
  return (
    <RelistenText
      className={excerpt ? 'text-base' : 'text-lg'}
      selectable={!excerpt}
      numberOfLines={lineLimit}
      style={{ lineHeight: excerpt ? 20 : 23 }}
    >
      {text.split(/\r\n?|\n/).map((line, index) => {
        const label = line.match(
          /^(d?sbd:|d?aud\d*:|source:|location:|transfer(?:red)?:|lineage:|taper:|recorded by|recorded and transferred by|transferred by)/i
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

export function RecordingOverview({
  source,
  indicators,
  variant = 'summary',
}: {
  source: Source;
  indicators?: ReactNode;
  variant?: 'summary' | 'details';
}) {
  const groupSegment = useGroupSegment();
  const provider = recordingProvider(source.links(), source.upstreamIdentifier);
  const { kind, mix, excerpt, lineLimit } = recordingPreview(source, provider.isArchive);
  const trackCount = source.sourceSets.reduce((total, set) => total + set.sourceTracks.length, 0);
  const fields = [
    ['Taper', source.taper],
    ['Transfer', source.transferrer],
    ['Source', source.source],
    ['Lineage', source.lineage],
  ] as const;

  return (
    <View className="w-full pt-3">
      <View className="flex-row flex-wrap items-center justify-between pb-3" style={{ gap: 8 }}>
        <View>
          <View className="flex-row flex-wrap items-center" style={{ columnGap: 8 }}>
            {!!source.duration && (
              <RelistenText className="text-xl font-semibold">
                {trackDuration(source.duration)}
              </RelistenText>
            )}
            {kind && <RecordingBadge kind={kind} />}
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
          <RecordingField
            key={label}
            label={label}
            stacked={value.length > 100 || value.includes('\n')}
          >
            <RelistenText selectable>{value}</RelistenText>
          </RecordingField>
        ) : null
      )}
      {mix && <RelistenText className="pb-1 font-semibold text-gray-100">{mix}</RelistenText>}
      {variant === 'summary' &&
        !!excerpt &&
        (source.source || source.lineage ? (
          <RecordingField label="Notes">
            <RecordingText lineLimit={lineLimit} text={excerpt} />
          </RecordingField>
        ) : (
          <RecordingText lineLimit={lineLimit} text={excerpt} />
        ))}
      <View className={variant === 'details' ? 'pb-4' : undefined}>
        <SourceLink {...provider} />
        <View className="flex-row flex-wrap items-start justify-between" style={{ columnGap: 12 }}>
          <UpdatedDate updatedAt={source.updatedAt} />
          {variant === 'summary' && (
            <Link
              href={{
                pathname: `/relisten/tabs/${groupSegment}/[artistUuid]/show/[showUuid]/source/[sourceUuid]/source_details`,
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
                accessibilityLabel={['Recording details', provider.identifier || provider.name]
                  .filter(Boolean)
                  .join(', ')}
                className="min-h-[44px] pt-1"
              >
                <RelistenText className="font-medium text-gray-100">
                  Recording details
                  <RecordingDisclosure />
                </RelistenText>
              </TouchableOpacity>
            </Link>
          )}
        </View>
      </View>
    </View>
  );
}

function UpdatedDate({ updatedAt }: { updatedAt: Date }) {
  return (
    <RelistenText className="pt-1.5 text-xs text-gray-400">
      Updated {dayjs(updatedAt).format('YYYY-MM-DD')}
    </RelistenText>
  );
}

export function SourceLink({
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
  if (!url) {
    return identifier ? (
      <RelistenText selectable className="py-2 text-sm text-gray-300">
        {identifier}
      </RelistenText>
    ) : null;
  }

  return (
    <TouchableOpacity
      accessibilityRole="link"
      accessibilityLabel={[name ? `View on ${name}` : label, identifier].filter(Boolean).join(', ')}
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
      className="min-h-[44px] justify-end pb-2"
    >
      <RelistenText className={identifier ? 'text-sm text-gray-300' : 'font-medium text-gray-300'}>
        {/* Keep the last two segments together so the file format does not wrap alone. */}
        {identifier ? identifier.replace(/\.(?=[^.]*\.)/g, '.\u200b') : label}
        {'\u00a0\u2197'}
      </RelistenText>
    </TouchableOpacity>
  );
}

export const SourceFooter: React.FC<{ source: Source }> = ({ source }) => {
  const provider = recordingProvider(source.links(), source.upstreamIdentifier);
  return (
    <View className="px-4 py-4">
      <SourceLink {...provider} />
      <UpdatedDate updatedAt={source.updatedAt} />
      {source
        .links()
        .filter((link) => link.url !== provider.url)
        .map((link) => (
          <SourceLink key={link.url} url={link.url} label={link.label} />
        ))}
    </View>
  );
};
