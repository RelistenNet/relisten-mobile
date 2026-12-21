import type { RecordingKind } from '@/relisten/realm/models/recording_kind';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import colors from 'tailwindcss/colors';
import { SourceTrackSucceededIndicator } from '@/relisten/components/source/source_track_offline_indicator';
import { Clipboard, TouchableOpacity, View, Text, useWindowDimensions } from 'react-native';
import { RelistenText } from '@/relisten/components/relisten_text';
import { Link, type Href } from 'expo-router';
import React, { useState } from 'react';
import { useObject } from '@/relisten/realm/schema';
import { SourceRecording } from '@/relisten/realm/models/catalog';
import { Source } from '@/relisten/realm/models/source';
import { useGroupSegment } from '@/relisten/util/routes';
import dayjs from 'dayjs';
import { openBrowserAsync } from 'expo-web-browser';
import { showToast } from '@/relisten/components/toast';
import { recordingPreview, recordingProvider } from './recording_notes';
import { trackDuration } from '@/relisten/util/duration';
import Plur from '@/relisten/components/plur';
import { DisclosureIndicator } from '@/relisten/components/disclosure_indicator';

// Source actions reserve three points above and below their visible 38-point minimum.
export const sourceActionHitSlop = { top: 3, bottom: 3 };

const labelColumn = 'w-24 items-end pr-3';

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

  const rating = source.avgRating ? source.humanizedAvgRating() : undefined;
  const stars = rating && (
    <RelistenText accessibilityLabel={`Rating ${rating}`} className="font-semibold">
      <Text className="text-amber-200">{'\u2605 '}</Text>
      {rating}
    </RelistenText>
  );
  if (!source.reviewCount) return stars;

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
          rating && `Rating ${rating}`,
        ]
          .filter(Boolean)
          .join(', ')}
        hitSlop={{ top: 12, bottom: 12 }}
        className="flex-row flex-wrap items-center self-start"
        style={{ columnGap: 8 }}
      >
        {stars}
        <RelistenText className="font-semibold">
          <Plur word="Review" count={source.reviewCount} />
          <RecordingDisclosure />
        </RelistenText>
      </TouchableOpacity>
    </Link>
  );
}

function RecordingField({
  label,
  value,
  stacked,
  details,
}: {
  label: string;
  value: string;
  stacked: boolean;
  details?: Href;
}) {
  const [overflow, setOverflow] = useState(false);
  return (
    <View className={stacked ? 'py-1' : 'flex-row pb-1'}>
      <View className={stacked ? 'pb-1' : labelColumn}>
        <RelistenText className="text-sm leading-5 text-gray-300">{label}</RelistenText>
      </View>
      <View className={stacked ? 'flex-row items-end' : 'flex-1 flex-row items-end'}>
        <View className="flex-1">
          <RelistenText
            className="leading-5"
            selectable={!details}
            numberOfLines={details ? 2 : undefined}
          >
            {value}
          </RelistenText>
          {/* iOS reports only visible lines. Measure one extra without moving the rows below. */}
          {details && !overflow && (
            <RelistenText
              accessible={false}
              pointerEvents="none"
              className="absolute inset-x-0 top-0 leading-5 opacity-0"
              numberOfLines={3}
              onTextLayout={({ nativeEvent }) => setOverflow(nativeEvent.lines.length > 2)}
            >
              {value}
            </RelistenText>
          )}
        </View>
        {overflow && details && (
          <Link href={details} asChild>
            <TouchableOpacity
              accessibilityRole="link"
              accessibilityLabel={'More ' + label.toLowerCase()}
              className="min-h-[40px] justify-end pl-2"
            >
              <RelistenText className="text-sm leading-5 font-semibold text-relisten-blue-200">
                More
              </RelistenText>
            </TouchableOpacity>
          </Link>
        )}
      </View>
    </View>
  );
}

const recordingLabels = {
  MATRIX: 'Matrix',
  FM: 'FM broadcast',
  AUD: 'Audience recording',
  SBD: 'Soundboard',
};

function spokenDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return [
    hours && `${hours} hour${hours === 1 ? '' : 's'}`,
    minutes && `${minutes} minute${minutes === 1 ? '' : 's'}`,
    seconds < 60 && `${Math.floor(seconds)} seconds`,
  ]
    .filter(Boolean)
    .join(' ');
}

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

export function RecordingText({ text }: { text: string }) {
  return (
    <RelistenText className="text-lg" selectable>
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
  favorite,
  downloaded,
  selected,
  variant = 'summary',
}: {
  source: Source;
  favorite?: boolean;
  downloaded?: boolean;
  selected?: boolean;
  variant?: 'summary' | 'details';
}) {
  const groupSegment = useGroupSegment();
  const links = source.links();
  const provider = recordingProvider(links, source.upstreamIdentifier);
  const recording = useObject(SourceRecording, source.uuid);
  const { kind, fields, excerpt, notes } = recordingPreview(source, provider.isArchive, recording);
  const trackCount = source.sourceSets.reduce((total, set) => total + set.sourceTracks.length, 0);
  const { fontScale, width } = useWindowDimensions();
  const stacked = width / fontScale < 350;
  const details: Href | undefined =
    variant === 'summary'
      ? {
          pathname: `/relisten/tabs/${groupSegment}/[artistUuid]/show/[showUuid]/source/[sourceUuid]/source_details`,
          params: {
            artistUuid: source.artistUuid,
            showUuid: source.showUuid,
            sourceUuid: source.uuid,
          },
        }
      : undefined;
  const preview = notes || excerpt;
  if (details && preview) fields.push(['Notes', preview]);
  const summary = [
    kind ? recordingLabels[kind] : 'Recording',
    source.duration && spokenDuration(source.duration),
    source.avgRating && `rated ${source.humanizedAvgRating()}`,
    source.reviewCount && `${source.reviewCount} review${source.reviewCount === 1 ? '' : 's'}`,
    selected && 'selected',
    favorite && 'favorite',
    downloaded && 'downloaded',
    `${trackCount} track${trackCount === 1 ? '' : 's'}`,
  ]
    .filter(Boolean)
    .join(', ');
  const isPhishNet =
    !!(source.reviewCount || source.avgRating) &&
    links.some(
      (link) =>
        (link.for_reviews || link.for_ratings) &&
        (link.provider === 'phish.net' || /^https?:\/\/(?:www\.)?phish\.net\//i.test(link.url))
    );
  const attribution = isPhishNet && (
    <RelistenText className="text-xs text-gray-300">Phish.net show</RelistenText>
  );
  const reviews = (
    <View className="shrink">
      <RecordingReviews source={source} />
    </View>
  );
  return (
    <View className="w-full pt-3">
      <View className="flex-row items-center gap-2">
        <View className="flex-1 flex-row items-center">
          <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={summary}
            className={stacked ? 'items-start' : labelColumn}
          >
            {kind && <RecordingBadge kind={kind} />}
          </View>
          {!stacked && reviews}
        </View>
        {!!source.duration && (
          <RelistenText className="text-lg font-semibold">
            {trackDuration(source.duration)}
          </RelistenText>
        )}
      </View>
      <View className="flex-row items-center pt-1">
        <View className={stacked ? 'flex-1 flex-row items-center' : labelColumn}>
          {stacked && reviews}
          {(favorite || downloaded) && (
            <View className="flex-row items-center gap-1">
              {favorite && (
                <MaterialCommunityIcons name="cards-heart" size={16} color={colors.blue['200']} />
              )}
              {downloaded && <SourceTrackSucceededIndicator size={16} />}
            </View>
          )}
        </View>
        {!stacked && <View className="flex-1">{attribution}</View>}
        <RelistenText className="text-sm text-gray-300">
          <Plur word="track" count={trackCount} />
        </RelistenText>
      </View>
      {stacked && attribution}
      <View className="h-2" />
      {fields.map(([label, value]) => (
        <RecordingField
          key={`${label}:${value}:${width}:${fontScale}`}
          label={label}
          value={value}
          stacked={stacked}
          details={details}
        />
      ))}
      {details ? (
        <View className={stacked ? 'items-start' : 'flex-row items-center py-1'}>
          <Link href={details} asChild>
            <TouchableOpacity
              accessibilityRole="link"
              accessibilityLabel="Recording details"
              className={
                stacked
                  ? 'min-h-[44px] justify-center'
                  : `min-h-[44px] justify-center ${labelColumn}`
              }
            >
              <RelistenText className="font-medium text-gray-100">
                Details
                <RecordingDisclosure />
              </RelistenText>
            </TouchableOpacity>
          </Link>
          <SourceLink {...provider} compact />
        </View>
      ) : (
        <View className={stacked ? 'pb-4' : 'pl-24 pb-4'}>
          <SourceLink {...provider} />
          <UpdatedDate updatedAt={source.updatedAt} />
        </View>
      )}
    </View>
  );
}

function UpdatedDate({ updatedAt }: { updatedAt: Date }) {
  return (
    <RelistenText className="text-xs text-gray-400">
      Updated {dayjs(updatedAt).format('YYYY-MM-DD')}
    </RelistenText>
  );
}

export function SourceLink({
  url,
  name,
  identifier,
  label,
  compact = false,
}: {
  compact?: boolean;
  url?: string;
  name?: string;
  identifier?: string;
  label?: string;
}) {
  if (!url) {
    return identifier ? (
      <RelistenText
        selectable={!compact}
        numberOfLines={compact ? 1 : undefined}
        className="shrink py-2 text-sm text-gray-300"
      >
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
      className={
        compact ? 'min-h-[44px] shrink flex-row items-center' : 'min-h-[44px] justify-end pb-1'
      }
    >
      {compact ? (
        <View className="shrink flex-row items-center rounded-md bg-white/5 px-2 py-1">
          <RelistenText
            numberOfLines={1}
            ellipsizeMode="middle"
            className="shrink text-xs text-gray-300"
          >
            {identifier || name || label}
          </RelistenText>
          <RelistenText className="pl-1 text-xs text-gray-300">{'\u2197'}</RelistenText>
        </View>
      ) : (
        <RelistenText
          className={identifier ? 'text-sm text-gray-300' : 'font-medium text-gray-300'}
        >
          {/* Keep the last two segments together so the file format does not wrap alone. */}
          {identifier ? identifier.replace(/\.(?=[^.]*\.)/g, '.\u200b') : label}
          {'\u00a0\u2197'}
        </RelistenText>
      )}
    </TouchableOpacity>
  );
}

export const SourceFooter: React.FC<{ source: Source }> = ({ source }) => {
  const provider = recordingProvider(source.links(), source.upstreamIdentifier);
  return (
    <View className="px-4 py-4">
      {source
        .links()
        .filter((link) => link.url !== provider.url)
        .map((link) => (
          <SourceLink key={link.url} url={link.url} label={link.label} />
        ))}
    </View>
  );
};
