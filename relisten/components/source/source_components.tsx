import { Clipboard, TouchableOpacity, View, Text } from 'react-native';
import { RelistenText } from '@/relisten/components/relisten_text';
import { Link } from 'expo-router';
import React, { PropsWithChildren, ReactNode } from 'react';
import { Source } from '@/relisten/realm/models/source';
import { useGroupSegment } from '@/relisten/util/routes';
import dayjs from 'dayjs';
import { openBrowserAsync } from 'expo-web-browser';
import { DisclosureIndicator } from '@/relisten/components/disclosure_indicator';
import { showToast } from '@/relisten/components/toast';
import { recordingPreview, recordingProvider, type RecordingKind } from './recording_notes';
import { trackDuration } from '@/relisten/util/duration';
import Plur from '@/relisten/components/plur';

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
        <RelistenText className="text-lg text-gray-400">{'\u203a'}</RelistenText>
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
          <RecordingField key={label} label={label}>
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
      <View className="flex-row items-center py-2" style={{ columnGap: 12 }}>
        <View className="flex-1">
          <SourceLink {...provider} updatedAt={source.updatedAt} />
        </View>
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
              className="min-h-[44px] max-w-[48%] justify-center"
            >
              <RelistenText className="text-right font-semibold text-relisten-blue-200">
                Recording details
                <DisclosureIndicator />
              </RelistenText>
            </TouchableOpacity>
          </Link>
        )}
      </View>
    </View>
  );
}

export function SourceLink({
  url,
  name,
  identifier,
  label,
  updatedAt,
}: {
  url?: string;
  name?: string;
  identifier?: string;
  label?: string;
  updatedAt?: Date;
}) {
  const updated = updatedAt && `Updated ${dayjs(updatedAt).format('YYYY-MM-DD')}`;
  const date = updated && (
    <RelistenText className="pt-1 text-xs text-gray-400">{updated}</RelistenText>
  );
  if (!url) {
    return (
      <>
        {!!identifier && <RelistenText selectable>{identifier}</RelistenText>}
        {date}
      </>
    );
  }

  return (
    <TouchableOpacity
      accessibilityRole="link"
      accessibilityLabel={[name ? `View on ${name}` : label, identifier, updated]
        .filter(Boolean)
        .join(', ')}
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
        {/* Wrap long Archive.org IDs between segments. Copy and announce the original. */}
        {identifier ? identifier.replace(/\./g, '.\u200b') : label}
        {'\u00a0\u2197'}
      </RelistenText>
      {date}
    </TouchableOpacity>
  );
}

export const SourceFooter: React.FC<{ source: Source }> = ({ source }) => {
  const provider = recordingProvider(source.links(), source.upstreamIdentifier);
  return (
    <View className="px-4 py-4">
      <SourceLink {...provider} updatedAt={source.updatedAt} />
      {source
        .links()
        .filter((link) => link.url !== provider.url)
        .map((link) => (
          <SourceLink key={link.url} url={link.url} label={link.label} />
        ))}
    </View>
  );
};
