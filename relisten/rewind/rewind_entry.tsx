import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Link } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Cassette, CASSETTE_PALETTES } from '@/relisten/rewind/graphics/cassette';
import { isRewindSeason, rewindYearFor } from '@/relisten/rewind/rewind_year';

/**
 * Explore's Rewind tray, shown December 1 through January 31. It appears
 * offline too: Rewind works from the history on the phone.
 */
export function RewindTray() {
  const now = new Date();
  if (!isRewindSeason(now)) {
    return null;
  }
  const year = rewindYearFor(now);
  const inProgress = year === now.getFullYear();

  return (
    <Link href={{ pathname: '/relisten/rewind', params: { year: String(year) } }} asChild>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open Relisten Rewind ${year}`}
        style={styles.tray}
      >
        <View style={styles.trayText}>
          <Text style={styles.trayEyebrow}>RELISTEN REWIND</Text>
          <Text style={styles.trayTitle}>Your {year} in shows</Text>
          <Text style={styles.traySubtitle}>
            {inProgress ? 'The year so far, from what you played' : 'Your finished year is ready'}
          </Text>
        </View>
        <Cassette width={84} detail="icon" palette={CASSETTE_PALETTES.bright} />
      </Pressable>
    </Link>
  );
}

/** Library › Recent Listening keeps Rewind all year, until the next December's. */
export function RewindLibraryRow() {
  const year = rewindYearFor(new Date());
  return (
    <Link href={{ pathname: '/relisten/rewind', params: { year: String(year) } }} asChild>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open Relisten Rewind ${year}`}
        style={styles.row}
      >
        <Cassette width={44} detail="icon" palette={CASSETTE_PALETTES.bright} />
        <View style={styles.trayText}>
          <Text style={styles.rowTitle}>Rewind {year}</Text>
          <Text style={styles.rowSubtitle}>Your year in shows</Text>
        </View>
        <MaterialCommunityIcons name="chevron-right" size={22} color="#8fa9b0" />
      </Pressable>
    </Link>
  );
}

const styles = StyleSheet.create({
  tray: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 12,
    marginTop: 8,
    marginBottom: 4,
    padding: 18,
    borderRadius: 16,
    backgroundColor: '#003b4a',
    gap: 12,
  },
  trayText: {
    flex: 1,
  },
  trayEyebrow: {
    color: '#7fe6ff',
    fontSize: 11,
    letterSpacing: 2,
    fontWeight: '700',
  },
  trayTitle: {
    color: '#e9fbff',
    fontSize: 22,
    fontWeight: '900',
    marginTop: 4,
  },
  traySubtitle: {
    color: '#b5dfe9',
    fontSize: 14,
    marginTop: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 14,
  },
  rowTitle: {
    color: 'white',
    fontSize: 17,
    fontWeight: '700',
  },
  rowSubtitle: {
    color: '#8fa9b0',
    fontSize: 13,
    marginTop: 2,
  },
});
