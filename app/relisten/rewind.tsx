import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from '@/relisten/rewind/rewind_text';
import {
  Body,
  CardFrame,
  Display,
  Eyebrow,
  StoryViewportProvider,
  useStoryViewport,
} from '@/relisten/rewind/cards/card_kit';
import { personaTitle } from '@/relisten/rewind/cards/persona_card';
import { LIGHT_CARDS, RewindCard } from '@/relisten/rewind/cards/rewind_cards';
import { Cassette } from '@/relisten/rewind/graphics/cassette';
import { REWIND_FONT_FILES } from '@/relisten/rewind/graphics/fonts';
import type { RewindStats } from '@/relisten/rewind/compute_rewind';
import type { RewindCardKind } from '@/relisten/rewind/rewind_deck';
import { formatCount } from '@/relisten/rewind/rewind_format';
import { rewindYearFor } from '@/relisten/rewind/rewind_year';
import { shareCard } from '@/relisten/rewind/share/share_card';
import { shareDetails } from '@/relisten/rewind/share/share_details';
import { StoryPlayer } from '@/relisten/rewind/story_player';
import { useRewind } from '@/relisten/rewind/use_rewind';
import { PHONE_SIZE, REWIND_IN_WINDOW } from '@/relisten/rewind/rewind_presentation';

/**
 * Relisten Rewind: the listener's year as a full-screen story. Opens to a
 * loading screen while missing catalog data is filled in, then plays the
 * deck. `year` defaults to the year Rewind covers today.
 */
export default function RewindScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ year?: string }>();
  const year = Number(params.year) || rewindYearFor(new Date());
  const rewind = useRewind(year);
  // Bundled fonts load while the history is prepared; the deck waits for both.
  const [fontsLoaded, fontError] = useFonts(REWIND_FONT_FILES);
  const state: typeof rewind =
    rewind.phase === 'ready' && !fontsLoaded && !fontError ? { phase: 'computing' } : rewind;
  const close = () => router.back();

  let content: React.ReactNode;
  switch (state.phase) {
    case 'preparing':
    case 'computing':
      content = <RewindLoading state={state} year={year} />;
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
      content = <Deck cards={state.deck.cards} stats={state.stats} onClose={close} />;
      break;
  }

  const showsOwnChrome = state.phase === 'ready' && state.deck.kind === 'deck';
  const story = (
    <View style={styles.root}>
      <StatusBar style="light" />
      {content}
      {!showsOwnChrome && <CloseButton onPress={close} />}
    </View>
  );
  return REWIND_IN_WINDOW ? <StoryWindow onClose={close}>{story}</StoryWindow> : story;
}

/**
 * On iPad the story is a phone-shaped window over a dimmed backdrop; a
 * full-screen story there stretched every card. The cards lay out at a real
 * phone size (a narrower window wrapped words off the card) and the window
 * scales that down to fit the iPad's height. Tapping outside closes it.
 */
function StoryWindow({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const window = useWindowDimensions();
  const scale = Math.min(
    1,
    (window.height - WINDOW_MARGIN * 2) / PHONE_SIZE.height,
    (window.width - WINDOW_MARGIN * 2) / PHONE_SIZE.width
  );
  const viewport = { ...PHONE_SIZE, insetTop: 8, insetBottom: 8 };

  return (
    <View style={styles.backdrop}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close Rewind"
      />
      <View
        style={[
          styles.window,
          { width: PHONE_SIZE.width * scale, height: PHONE_SIZE.height * scale },
        ]}
      >
        <View style={[PHONE_SIZE, { transform: [{ scale }], transformOrigin: 'top left' }]}>
          <StoryViewportProvider value={viewport}>{children}</StoryViewportProvider>
        </View>
      </View>
    </View>
  );
}

function Deck({
  cards,
  stats,
  onClose,
}: {
  cards: RewindCardKind[];
  stats: RewindStats;
  onClose: () => void;
}) {
  return (
    <StoryPlayer
      count={cards.length}
      onClose={onClose}
      onShare={(frame, index) =>
        shareCard(frame, shareDetails(cards[index], stats, personaTitle(stats.persona.traits)))
      }
      isLightCard={(index) => LIGHT_CARDS.has(cards[index])}
      cardLabel={(index) => cardAccessibilityLabel(cards[index], stats)}
      renderCard={(index) => <RewindCard kind={cards[index]} stats={stats} />}
    />
  );
}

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
    case 'summary':
      return `Your ${stats.year} summary: top artists, songs, shows, jams and venues.`;
  }
}

function RewindLoading({
  state,
  year,
}: {
  state: { phase: 'preparing'; done: number; total: number } | { phase: 'computing' };
  year: number;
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
      <Cassette width={240} spinning title={`Relisten Rewind ${year}`} />
      <Text style={styles.loadingText}>{label}</Text>
    </View>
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
          : `Your ${year} had ${formatCount(shows)} ${shows === 1 ? 'show' : 'shows'}. Rewind needs ${needed}.`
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
      <Display color="#e9fbff" size={56}>
        {title}
      </Display>
      <Body color="#e9fbff">{body}</Body>
      {children}
    </CardFrame>
  );
}

function CloseButton({ onPress, label = 'Close Rewind' }: { onPress: () => void; label?: string }) {
  const { insetTop } = useStoryViewport();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={10}
      style={[styles.close, { top: insetTop + 21 }]}
    >
      <MaterialCommunityIcons name="close" size={22} color="white" />
    </Pressable>
  );
}

const WINDOW_MARGIN = 40;

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#001d24',
  },
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.75)',
  },
  window: {
    borderRadius: 28,
    overflow: 'hidden',
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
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
