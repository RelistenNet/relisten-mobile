import { useReducedMotion } from 'react-native-reanimated';
import { RelistenText } from '@/relisten/components/relisten_text';
import { Show } from '@/relisten/realm/models/show';
import { tw } from '@/relisten/util/tw';
import React, { Ref, memo, PropsWithChildren, useState } from 'react';
import {
  LayoutChangeEvent,
  Pressable,
  useWindowDimensions,
  View,
  ViewInstance,
  ViewProps,
} from 'react-native';
import ContentLoader, { Rect } from 'react-content-loader/native';
import Plur from './plur';
import { ShowLink } from '@/relisten/util/push_show';
import { PopularityIndicator } from '@/relisten/components/popularity_indicator';

export function ShowCardContainer({
  cn,
  className,
  children,
  innerRef = undefined,
  ...props
}: {
  cn?: string;
  className?: string;
  innerRef?: Ref<ViewInstance>;
} & ViewProps &
  PropsWithChildren) {
  const { fontScale } = useWindowDimensions();

  const width = Math.round(176 * fontScale);

  return (
    <View
      className={tw(`shrink pl-1 pr-1 first:pl-0 last:pr-0`, cn, className)}
      style={{ width }}
      ref={innerRef}
      {...props}
    >
      {children}
    </View>
  );
}

export interface ShowCardContentsProps {
  title: React.ReactNode;
  subtitle?: string;
  details?: ReadonlyArray<string>;
  footer?: React.ReactNode;
  textClassName?: string;
  innerRef?: Ref<ViewInstance>;
}
export function ShowCardTitle({
  children,
  textClassName,
}: {
  children: React.ReactNode;
  textClassName?: string;
}) {
  return (
    <RelistenText className={tw('text-base font-semibold', textClassName)}>{children}</RelistenText>
  );
}

export function ShowCardContents({
  title,
  subtitle,
  details,
  footer,
  className,
  textClassName,
  innerRef = undefined,
  ...props
}: ShowCardContentsProps & ViewProps) {
  return (
    <View
      className={tw('rounded-xl border border-white/10 bg-slate-700/80 p-2 shadow-sm', className)}
      ref={innerRef}
      {...props}
    >
      {title}
      {subtitle && (
        <RelistenText
          className={tw('pt-0.5 text-sm text-gray-200', textClassName)}
          numberOfLines={1}
          ellipsizeMode="tail"
        >
          {subtitle}
        </RelistenText>
      )}
      {(details || []).map((d, idx) => (
        <RelistenText
          numberOfLines={1}
          key={idx}
          className={tw('pt-0.5 text-xs text-gray-200', textClassName)}
        >
          {d}
        </RelistenText>
      ))}
      {footer}
    </View>
  );
}

function ShowCardMetaChip({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <View className={tw('rounded-full bg-black/20 px-1.5 py-0.5', className)}>{children}</View>
  );
}

/** A show in a tray. It opens in the current tab's stack. */
export function ShowCard({
  show,
  sourceUuid,
  showArtist = true,
  ...props
}: {
  show: Show;
  sourceUuid?: string;
  showArtist?: boolean;
} & ViewProps) {
  const details: string[] = [];

  if (show.venue) {
    if (show.venue.name) {
      details.push(show.venue.name.trim());
    }

    if (show.venue.location) {
      details.push(show.venue.location.trim());
    }
  } else {
    details.push('Venue Unknown');
  }

  return (
    <ShowCardContainer {...props}>
      <ShowLink
        show={{
          artist: show.artist,
          showUuid: show.uuid,
          sourceUuid: sourceUuid,
        }}
        asChild
      >
        <Pressable
          style={({ pressed }) => (pressed ? { transform: [{ scale: 0.975 }] } : undefined)}
        >
          {({ pressed }) => (
            <ShowCardContents
              className={pressed ? 'border-white/20 bg-slate-600/90 opacity-90' : undefined}
              title={
                <View className="flex flex-row items-center justify-between">
                  <ShowCardTitle>{show.displayDate}</ShowCardTitle>
                  <RelistenText cn="text-xs text-gray-200">
                    {/* <Plur word={'Review'} count={source.reviewCount} /> */}
                    {show.avgRating ? ` ${show.humanizedAvgRating()}★` : ''}
                  </RelistenText>
                </View>
              }
              subtitle={showArtist && show.artist?.name ? show.artist?.name : undefined}
              details={details}
              footer={
                <View className="flex-row items-center pt-1">
                  <View className="flex-1 flex-row items-center pr-2">
                    <ShowCardMetaChip>
                      <RelistenText numberOfLines={1} className="text-xs text-gray-100">
                        <Plur word="tape" count={show.sourceCount} />
                      </RelistenText>
                    </ShowCardMetaChip>
                    {show.hasSoundboardSource ? (
                      <>
                        <View className="w-1" />
                        <ShowCardMetaChip>
                          <RelistenText
                            numberOfLines={1}
                            className="text-xs font-semibold text-gray-100"
                          >
                            SBD
                          </RelistenText>
                        </ShowCardMetaChip>
                      </>
                    ) : null}
                  </View>
                  <View className="ml-auto items-end">
                    {show.popularity ? (
                      <ShowCardMetaChip>
                        <PopularityIndicator
                          popularity={show.popularity?.snapshot()}
                          isTrendingSort={false}
                          showIcon={false}
                          cn="items-center"
                        />
                      </ShowCardMetaChip>
                    ) : null}
                  </View>
                </View>
              }
            />
          )}
        </Pressable>
      </ShowLink>
    </ShowCardContainer>
  );
}

export function ShowCardLoader({
  showArtist = true,
  showVenue = true,
  footer,
  footerRows = 1,
  ...props
}: {
  showArtist: boolean;
  showVenue: boolean;
  /**
   * The footer of the card that will replace the loader, filled with sample
   * values. It is laid out invisibly so the loader matches that card's height.
   * Defaults to a ShowCard's tape and popularity chips.
   */
  footer?: React.ReactNode;
  /** How many lines `footer` takes, so the loader draws a bar for each. */
  footerRows?: number;
} & ViewProps) {
  const [contentsLayout, setContentsLayout] = useState<
    { width: number; height: number; left: number; top: number } | undefined
  >();

  const onContentsLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    const nextLayout = {
      width: layout.width,
      height: layout.height,
      left: Math.floor(layout.x),
      top: Math.floor(layout.y),
    };

    setContentsLayout((currentLayout) => {
      if (
        currentLayout &&
        currentLayout.width === nextLayout.width &&
        currentLayout.height === nextLayout.height &&
        currentLayout.left === nextLayout.left &&
        currentLayout.top === nextLayout.top
      ) {
        return currentLayout;
      }

      return nextLayout;
    });
  };

  return (
    // One "Loading" element, so VoiceOver doesn't read the invisible sample text.
    <ShowCardContainer accessible accessibilityLabel="Loading" {...props}>
      <ShowCardContents
        title={
          <View className="flex flex-row items-center justify-between">
            <ShowCardTitle textClassName="opacity-0">Show loading...</ShowCardTitle>
            <RelistenText cn="text-xs text-gray-200 opacity-0">0.0★</RelistenText>
          </View>
        }
        subtitle={showArtist ? 'Artist loading' : undefined}
        details={
          showVenue ? ['Venue name loading...', 'Venue location loading...'] : ['Venue loading...']
        }
        footer={
          footer ? (
            <View className="opacity-0">{footer}</View>
          ) : (
            <View className="flex-row items-center pt-1 opacity-0">
              <View className="flex-1 flex-row items-center pr-2">
                <ShowCardMetaChip className="mr-1">
                  <RelistenText numberOfLines={1} className="text-xs text-gray-100">
                    99 tapes
                  </RelistenText>
                </ShowCardMetaChip>
                <View className="w-1" />
                <ShowCardMetaChip>
                  <RelistenText numberOfLines={1} className="text-xs font-semibold text-gray-100">
                    SBD
                  </RelistenText>
                </ShowCardMetaChip>
              </View>
              <View className="ml-auto items-end">
                <ShowCardMetaChip>
                  <RelistenText numberOfLines={1} className="text-xs text-gray-100">
                    0.0k 1y
                  </RelistenText>
                </ShowCardMetaChip>
              </View>
            </View>
          )
        }
        onLayout={onContentsLayout}
        textClassName="opacity-0"
      />
      {contentsLayout && (
        <View
          className="absolute"
          style={{ left: contentsLayout.left, top: contentsLayout.top }}
          pointerEvents="none"
        >
          <ShowCardLoaderLines
            width={contentsLayout.width}
            height={contentsLayout.height}
            rows={1 + (showArtist ? 1 : 0) + (showVenue ? 2 : 1) + footerRows}
          />
        </View>
      )}
    </ShowCardContainer>
  );
}

/** Bar widths, as fractions of the card's text width, for the rows after the title. */
const LOADER_ROW_WIDTHS = [0.5, 0.8, 0.62, 0.7];
/** The card's padding (p-2). */
const LOADER_INSET = 8;

/**
 * One bar per line of the card it stands in for, drawn at the card's own size
 * and top-aligned like its text: a wider title, the lines under it, and a pill
 * where the chips go.
 */
function ShowCardLoaderLines({
  width,
  height,
  rows,
}: {
  width: number;
  height: number;
  rows: number;
}) {
  const reducedMotion = useReducedMotion();
  const textWidth = width - LOADER_INSET * 2;
  const pitch = (height - LOADER_INSET * 2) / rows;

  const bars = Array.from({ length: rows }, (_, row) => {
    const top = LOADER_INSET + row * pitch;

    if (row === 0) {
      return (
        <Rect key={row} x={LOADER_INSET} y={top + 3} rx={4} width={textWidth * 0.6} height={12} />
      );
    }

    if (row === rows - 1) {
      return (
        <Rect key={row} x={LOADER_INSET} y={top + 3} rx={7} width={textWidth * 0.28} height={14} />
      );
    }

    const barWidth = textWidth * LOADER_ROW_WIDTHS[(row - 1) % LOADER_ROW_WIDTHS.length];
    return <Rect key={row} x={LOADER_INSET} y={top + 5} rx={3} width={barWidth} height={8} />;
  });

  return (
    <ContentLoader
      animate={!reducedMotion}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      foregroundColor="rgb(160, 160, 160)"
      backgroundColor="rgb(130, 130, 130)"
      opacity={0.5}
    >
      {bars}
    </ContentLoader>
  );
}

export const ShowCardStandbyTray = memo(function ShowCardStandbyTray({
  showArtist,
  showVenue,
}: {
  showArtist: boolean;
  showVenue: boolean;
}) {
  return (
    <View className="overflow-hidden pb-2 pl-3">
      <View className="flex-row">
        <ShowCardLoader showArtist={showArtist} showVenue={showVenue} />
      </View>
    </View>
  );
});
