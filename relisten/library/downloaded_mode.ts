// My Library's Downloaded mode: an installation preference, like the player's
// time display. It lives outside Realm because it changes what My Library
// shows, not the listener's library or queue, and it isn't synced.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { log } from '@/relisten/util/logging';
import { useEffect, useSyncExternalStore } from 'react';

const STORAGE_KEY = 'relisten.myLibrary.downloaded-mode';

class DownloadedModePreference {
  private value = false;
  private listeners = new Set<() => void>();
  private loadPromise?: Promise<void>;
  private writes = Promise.resolve();
  private selectedInSession = false;

  getSnapshot = () => this.value;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Load once. A tap made before storage responds takes precedence. */
  load = () => {
    this.loadPromise ??= AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (!this.selectedInSession && stored === 'on') {
          this.value = true;
          this.listeners.forEach((listener) => listener());
        }
      })
      .catch((error) => {
        log.warn('Unable to read My Library downloaded mode', error);
      });
    return this.loadPromise;
  };

  /** Publish at once, then save, keeping saves in tap order. */
  toggle = () => {
    this.selectedInSession = true;
    this.value = !this.value;
    this.listeners.forEach((listener) => listener());
    const stored = this.value ? 'on' : 'off';
    this.writes = this.writes
      .then(() => AsyncStorage.setItem(STORAGE_KEY, stored))
      .catch((error) => {
        log.warn('Unable to save My Library downloaded mode', error);
      });
    return this.writes;
  };
}

const downloadedModePreference = new DownloadedModePreference();

/** Turns Downloaded mode on, for links that point offline listeners to My Library. */
export function showDownloadedMode() {
  if (!downloadedModePreference.getSnapshot()) {
    void downloadedModePreference.toggle();
  }
}

/**
 * Whether My Library shows only what's on this device, and the toggle. The
 * choice is remembered, so someone who lives offline opens straight into it.
 */
export function useDownloadedMode(): [boolean, () => void] {
  const downloadedMode = useSyncExternalStore(
    downloadedModePreference.subscribe,
    downloadedModePreference.getSnapshot
  );

  useEffect(() => {
    void downloadedModePreference.load();
  }, []);

  return [downloadedMode, downloadedModePreference.toggle];
}
