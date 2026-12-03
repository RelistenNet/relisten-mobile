import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CardFrame, Eyebrow, Headline, Body } from '@/relisten/rewind/cards/card_kit';
import { personaTitle, RewindCard } from '@/relisten/rewind/cards/rewind_cards';
import type { RewindStats } from '@/relisten/rewind/compute_rewind';
import type { RewindCardKind } from '@/relisten/rewind/rewind_deck';
import { formatCount } from '@/relisten/rewind/rewind_format';
import { rewindYearFor } from '@/relisten/rewind/rewind_year';
import { SharePanel } from '@/relisten/rewind/share/share_panel';
import { StoryPlayer } from '@/relisten/rewind/story_player';
import { useRewind } from '@/relisten/rewind/use_rewind';

/**
 * Relisten Rewind: the listener's year as a full-screen story. Opens to a
 * loading screen while missing catalog data is filled in, then plays the
 * deck. `year` defaults to the year Rewind covers today.
 */
export default function RewindScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ year?: string }>();
  const year = Number(params.year) || rewindYearFor(new Date());
  const state = useRewind(year);
  const [sharing, setSharing] = useState(false);
  const close = () => router.back();

  let content: React.ReactNode;
  switch (state.phase) {
    case 'preparing':
    case 'computing':
      content = <RewindLoading state={state} />;
      break;
    case 'history_off':
      content = (
        <HistoryOffCard
          year={year}
          onOpenSettings={() => router.replace('/relisten/tabs/(relisten)')}
        />
      );
      break;
    case 'failed':
      content = (
        <MessageCard
          eyebrow={`Rewind ${year}`}
          title="Rewind couldn't open"
          body="Something went wrong reading your listening history. Try again in a moment."
        />
      );
      break;
    case 'ready':
      if (state.deck.kind === 'locked') {
        content = <LockedCard year={year} shows={state.deck.shows} needed={state.deck.needed} />;
        break;
      }
      content = (
        <Deck
          cards={state.deck.cards}
          stats={state.stats}
          onClose={close}
          onShare={() => setSharing(true)}
          paused={sharing}
        />
      );
      break;
  }

  const showsOwnChrome = state.phase === 'ready' && state.deck.kind === 'deck';
  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {content}
      {!showsOwnChrome && <CloseButton onPress={close} />}
      {sharing && state.phase === 'ready' && (
        <View style={StyleSheet.absoluteFill}>
          <SharePanel stats={state.stats} />
          <CloseButton onPress={() => setSharing(false)} label="Close sharing" />
        </View>
      )}
    </View>
  );
}

function Deck({
  cards,
  stats,
  onClose,
  onShare,
  paused,
}: {
  paused: boolean;
  cards: RewindCardKind[];
  stats: RewindStats;
  onClose: () => void;
  onShare: () => void;
}) {
  return (
    <StoryPlayer
      count={cards.length}
      onClose={onClose}
      onShare={onShare}
      paused={paused}
      isLightCard={(index) => LIGHT_CARDS.has(cards[index])}
      cardLabel={(index) => cardAccessibilityLabel(cards[index], stats)}
      renderCard={(index) =>
        cards[index] === 'share' ? (
          <SharePanel stats={stats} />
        ) : (
          <RewindCard kind={cards[index]} stats={stats} />
        )
      }
    />
  );
}

const LIGHT_CARDS = new Set<RewindCardKind>(['setlist', 'anniversaries', 'persona']);

/** A one-line summary per card for VoiceOver, which reads the card as one element. */
function cardAccessibilityLabel(kind: RewindCardKind, stats: RewindStats): string {
  switch (kind) {
    case 'cover':
      return `Your ${stats.year} on Relisten: ${formatCount(stats.totals.shows)} shows, ${formatCount(stats.totals.plays)} tracks, ${formatCount(stats.totals.artists)} artists.`;
    case 'tapes':
      return `${formatCount(stats.totals.shows)} tapes, one for every show.`;
    case 'time_machine':
      return `You spent the most time in ${stats.timeMachine.peakYear}.`;
    case 'home_venue':
      return `Your home venue: ${stats.venues.top[0]?.name}.`;
    case 'setlist':
      return `Your setlist: ${stats.setlist.songs.map((song) => song.name).join(', ')}.`;
    case 'version_hunter':
      return `Version hunter: ${stats.versionHunter?.songName}, from ${stats.versionHunter?.showCount} shows.`;
    case 'jam':
      return `The longest track you played: ${stats.jam?.longest.title}.`;
    case 'soundboards': {
      const { soundboardPlays, otherPlays } = stats.soundboards;
      return `${Math.round((soundboardPlays / (soundboardPlays + otherPlays)) * 100)} percent of your plays were soundboards.`;
    }
    case 'clock':
      return `Longest streak: ${stats.clock.longestStreak} days in a row with a play.`;
    case 'anniversaries':
      return `${stats.anniversaries.length} shows played on their anniversaries.`;
    case 'persona':
      return `Your persona: ${personaTitle(stats.persona.traits)}.`;
    case 'share':
      return 'Share your year.';
  }
}

function RewindLoading({
  state,
}: {
  state: { phase: 'preparing'; done: number; total: number } | { phase: 'computing' };
}) {
  const label =
    state.phase === 'preparing' && state.total > 0
      ? `Rewinding ${formatCount(state.done)} of ${formatCount(state.total)} tracks…`
      : 'Rewinding…';
  return (
    <View
      style={styles.loading}
      accessible
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
    >
      <View style={styles.cassette}>
        <Reel />
        <Reel />
      </View>
      <Text style={styles.loadingText}>{label}</Text>
    </View>
  );
}

function Reel() {
  const reducedMotion = useReducedMotion();
  const rotation = useSharedValue(0);
  useEffect(() => {
    if (!reducedMotion) {
      rotation.set(withRepeat(withTiming(-360, { duration: 1400, easing: Easing.linear }), -1));
    }
  }, [reducedMotion, rotation]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${rotation.get()}deg` }] }));
  return (
    <Animated.View style={[styles.reel, spin]}>
      <MaterialCommunityIcons name="cog" size={46} color="#3cdbff" />
    </Animated.View>
  );
}

function LockedCard({ year, shows, needed }: { year: number; shows: number; needed: number }) {
  const inProgress = year === new Date().getFullYear();
  return (
    <MessageCard
      eyebrow={`Rewind ${year}`}
      title={`${formatCount(shows)} of ${needed} shows`}
      body={
        inProgress
          ? `A few more shows this year and your Rewind unlocks.`
          : `Your ${year} had ${formatCount(shows)} ${shows === 1 ? 'show' : 'shows'}. Rewind needs ${needed}; ${year + 1} starts now.`
      }
    >
      <View style={styles.meter}>
        <View style={[styles.meterFill, { width: `${Math.min(1, shows / needed) * 100}%` }]} />
      </View>
    </MessageCard>
  );
}

function HistoryOffCard({ year, onOpenSettings }: { year: number; onOpenSettings: () => void }) {
  return (
    <MessageCard
      eyebrow={`Rewind ${year}`}
      title="Listening history is off"
      body="Rewind is built from the shows you play. Turn on Track Listening History in Settings to start your next one."
    >
      <Pressable accessibilityRole="button" onPress={onOpenSettings} style={styles.action}>
        <Text style={styles.actionText}>Open Settings</Text>
      </Pressable>
    </MessageCard>
  );
}

function MessageCard({
  eyebrow,
  title,
  body,
  children,
}: {
  eyebrow: string;
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  return (
    <CardFrame background="#003b4a">
      <Eyebrow color="#7fe6ff">{eyebrow}</Eyebrow>
      <Headline color="#e9fbff" size={48}>
        {title}
      </Headline>
      <Body color="#e9fbff">{body}</Body>
      {children}
    </CardFrame>
  );
}

function CloseButton({ onPress, label = 'Close Rewind' }: { onPress: () => void; label?: string }) {
  const insets = useSafeAreaInsets();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={10}
      style={[styles.close, { top: insets.top + 21 }]}
    >
      <MaterialCommunityIcons name="close" size={22} color="white" />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#001d24',
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
  },
  cassette: {
    flexDirection: 'row',
    gap: 48,
    paddingHorizontal: 36,
    paddingVertical: 26,
    borderRadius: 14,
    borderWidth: 3,
    borderColor: '#1f4e5a',
  },
  reel: {
    width: 46,
    height: 46,
  },
  loadingText: {
    color: '#dff8ff',
    fontSize: 17,
    fontWeight: '600',
  },
  meter: {
    height: 10,
    borderRadius: 5,
    backgroundColor: 'rgba(255,255,255,0.15)',
    marginTop: 28,
    overflow: 'hidden',
  },
  meterFill: {
    height: 10,
    backgroundColor: '#3cdbff',
  },
  action: {
    marginTop: 28,
    alignSelf: 'flex-start',
    backgroundColor: '#3cdbff',
    borderRadius: 22,
    paddingHorizontal: 20,
    height: 44,
    justifyContent: 'center',
  },
  actionText: {
    color: '#001d24',
    fontWeight: '800',
    fontSize: 16,
  },
  close: {
    position: 'absolute',
    right: 12,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
