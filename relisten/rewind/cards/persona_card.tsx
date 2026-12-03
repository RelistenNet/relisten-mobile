import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/relisten/rewind/rewind_text';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { CardFrame, Display, useCardSurface } from '@/relisten/rewind/cards/card_kit';
import {
  PERSONA_THRESHOLDS,
  PERSONA_TRAITS,
  type PersonaTrait,
  type RewindStats,
} from '@/relisten/rewind/compute_rewind';
import { CardGradient } from '@/relisten/rewind/graphics/charts';
import { DISPLAY_FONT, LEAD_FONT, MONO_BOLD } from '@/relisten/rewind/graphics/fonts';
import { formatCount } from '@/relisten/rewind/rewind_format';

const INK = '#10070f';
const CREAM = '#fff6e8';

/**
 * Each trait's name and the sentence its number goes in ("#" marks the
 * number). Shares show as percentages; counts as numbers with `unit`.
 */
const TRAITS: Record<PersonaTrait, { title: string; sentence: string; unit?: string }> = {
  night_owl: { title: 'The Night Owl', sentence: '# of your plays started between 9 PM and 4 AM' },
  early_bird: { title: 'The Early Bird', sentence: '# of your plays started between 5 and 10 AM' },
  weekend_warrior: {
    title: 'The Weekend Warrior',
    sentence: '# of your plays were on a Saturday or Sunday',
  },
  board_purist: {
    title: 'The Board Purist',
    sentence: '# of your plays were soundboard recordings',
  },
  time_traveler: {
    title: 'The Time Traveler',
    sentence: '# of your plays were recorded 40 or more years earlier',
  },
  jam_chaser: {
    title: 'The Jam Chaser',
    sentence: '# of your listening time was tracks over 15 minutes',
  },
  loyalist: { title: 'The Loyalist', sentence: '# of your plays were your top artist' },
  explorer: { title: 'The Explorer', sentence: 'You played # different artists', unit: 'artists' },
  deep_diver: { title: 'The Deep Diver', sentence: 'You played # different shows', unit: 'shows' },
  rewinder: {
    title: 'The Rewinder',
    sentence: 'You went back to one show on # different days',
    unit: 'days',
  },
  regular: { title: 'The Regular', sentence: 'You played something # days in a row', unit: 'days' },
  living_room_dj: { title: 'The Living Room DJ', sentence: '# of your plays went to Sonos' },
};

export function personaTitle(traits: PersonaTrait[]) {
  return traits[0] ? TRAITS[traits[0]].title : undefined;
}

/**
 * The listener's strongest persona on a badge, then every persona they
 * earned with the number behind it, measured against the line that earns it.
 * On screen the badge first spins through every persona's name and lands on
 * theirs, which shows there were others to get without listing them; the
 * details fade in once it lands. Shared images and Reduce Motion skip the
 * spin.
 */
export function PersonaCard({ stats }: { stats: RewindStats }) {
  const surface = useCardSurface();
  const reducedMotion = useReducedMotion();
  const [main, ...others] = stats.persona.traits;
  const shown = useBadgeReel(main, surface.kind === 'screen' && !reducedMotion);
  const details = useFadeInWhen(shown === main);

  return (
    <CardFrame
      background="#ffd23f"
      backdrop={
        <CardGradient
          kind="linear"
          angle="diagonal"
          stops={[
            [0, '#ff7a1a'],
            [0.3, '#ffd23f'],
            [0.55, '#7dffc2'],
            [0.8, '#3cdbff'],
            [1, '#ff9cf0'],
          ]}
        />
      }
    >
      <View style={styles.badge}>
        <Text style={styles.badgeKicker}>YOU ARE</Text>
        <Display color={CREAM} size={44} lines={3} style={{ textAlign: 'center' }}>
          {TRAITS[shown].title.replace(/^The /, 'The\n')}
        </Display>
      </View>

      <Animated.View style={[styles.details, details]}>
        <TraitTile trait={main} measure={stats.persona.measures[main]} />
        {others.length > 0 && <Text style={styles.alsoLabel}>YOU&apos;RE ALSO</Text>}
        {others.map((trait) => (
          <TraitTile key={trait} trait={trait} measure={stats.persona.measures[trait]} compact />
        ))}
      </Animated.View>
    </CardFrame>
  );
}

/**
 * A persona's sentence with its number, and a meter: the fill is the
 * listener's number, the tick is the least that earns the persona.
 */
function TraitTile({
  trait,
  measure,
  compact = false,
}: {
  trait: PersonaTrait;
  measure: number;
  compact?: boolean;
}) {
  const { title, sentence, unit } = TRAITS[trait];
  const threshold = PERSONA_THRESHOLDS[trait];
  const scale = unit ? Math.max(measure, threshold) * 1.25 : 1;
  const [before, after] = sentence.split('#');

  return (
    <View style={styles.tile}>
      {compact && <Text style={styles.tileTitle}>{title}</Text>}
      <Text style={styles.sentence}>
        {before}
        <Text style={styles.number}>{formatMeasure(measure, unit)}</Text>
        {after}
      </Text>
      <View style={styles.meter}>
        <View style={[styles.meterFill, { width: `${Math.min(1, measure / scale) * 100}%` }]} />
        <View style={[styles.meterTick, { left: `${(threshold / scale) * 100}%` }]} />
      </View>
      <Text style={styles.meterCaption}>
        {`${formatMeasure(threshold, unit)}${unit ? ` ${unit}` : ''} earns it`.toUpperCase()}
      </Text>
    </View>
  );
}

function formatMeasure(measure: number, unit: string | undefined) {
  return unit ? formatCount(measure) : `${Math.round(measure * 100)}%`;
}

/**
 * Steps the badge through every other persona, slowing down, and lands on
 * `final`. Returns the persona to show now.
 */
function useBadgeReel(final: PersonaTrait, enabled: boolean): PersonaTrait {
  const sequence = [...PERSONA_TRAITS.filter((trait) => trait !== final), final];
  const [step, setStep] = useState(enabled ? 0 : sequence.length - 1);

  useEffect(() => {
    if (!enabled || step >= sequence.length - 1) {
      return;
    }
    const timer = setTimeout(() => setStep(step + 1), 50 + step * step * 3);
    return () => clearTimeout(timer);
  }, [enabled, step, sequence.length]);

  return sequence[step];
}

function useFadeInWhen(visible: boolean) {
  const opacity = useSharedValue(visible ? 1 : 0);
  useEffect(() => {
    opacity.set(withTiming(visible ? 1 : 0, { duration: 300 }));
  }, [visible, opacity]);
  return useAnimatedStyle(() => ({ opacity: opacity.get() }));
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'center',
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: INK,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
    borderWidth: 8,
    borderColor: 'rgba(16,7,15,0.2)',
  },
  badgeKicker: {
    fontFamily: MONO_BOLD,
    fontSize: 11,
    letterSpacing: 2,
    color: CREAM,
    opacity: 0.7,
    marginBottom: 4,
  },
  details: {
    marginTop: 20,
    gap: 8,
  },
  alsoLabel: {
    fontFamily: MONO_BOLD,
    fontSize: 11,
    letterSpacing: 2,
    color: INK,
    marginTop: 6,
  },
  tile: {
    backgroundColor: 'rgba(255,255,255,0.72)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  tileTitle: {
    fontFamily: LEAD_FONT,
    fontSize: 18,
    color: INK,
    marginBottom: 2,
  },
  sentence: {
    fontSize: 14,
    lineHeight: 19,
    color: INK,
  },
  number: {
    fontFamily: DISPLAY_FONT,
    fontSize: 19,
  },
  meter: {
    height: 6,
    borderRadius: 3,
    marginTop: 8,
    backgroundColor: 'rgba(16,7,15,0.15)',
  },
  meterFill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: INK,
  },
  meterTick: {
    position: 'absolute',
    top: -3,
    width: 2,
    height: 12,
    marginLeft: -1,
    backgroundColor: '#e94f37',
  },
  meterCaption: {
    fontFamily: MONO_BOLD,
    fontSize: 9,
    letterSpacing: 1,
    color: '#b8321f',
    marginTop: 4,
  },
});
