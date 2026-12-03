import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Link } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
      <Pressable accessibilityRole="button" accessibilityLabel={`Open Relisten Rewind ${year}`}>
        {/* Link's asChild drops a style function, so the pressed style goes on a child. */}
        {({ pressed }) => (
          // The same press feedback as show cards.
          <View style={[styles.tray, pressed && styles.trayPressed]}>
            <View style={styles.trayText}>
              <Text style={styles.trayTitle}>Relisten Rewind {year}</Text>
              <Text style={styles.traySubtitle}>
                {inProgress
                  ? 'What you listened to this year, so far'
                  : 'What you listened to last year'}
              </Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={26} color="#7fe6ff" />
          </View>
        )}
      </Pressable>
    </Link>
  );
}

/** Library › Recent Listening keeps Rewind all year, until the next December's. */
export function RewindLibraryRow() {
  const year = rewindYearFor(new Date());
  return (
    <Link href={{ pathname: '/relisten/rewind', params: { year: String(year) } }} asChild>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open Relisten Rewind ${year}`}>
        {({ pressed }) => (
          <View style={[styles.row, pressed && styles.rowPressed]}>
            <View style={styles.trayText}>
              <Text style={styles.rowTitle}>Relisten Rewind {year}</Text>
              <Text style={styles.rowSubtitle}>What you listened to in {year}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={22} color="#8fa9b0" />
          </View>
        )}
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
  trayPressed: {
    backgroundColor: '#00576b',
    transform: [{ scale: 0.975 }],
  },
  trayText: {
    flex: 1,
  },
  trayTitle: {
    color: '#e9fbff',
    fontSize: 22,
    fontWeight: '900',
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
  rowPressed: {
    backgroundColor: 'rgba(255,255,255,0.08)',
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
