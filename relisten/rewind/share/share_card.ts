import * as Sharing from 'expo-sharing';
import type { ComponentRef, RefObject } from 'react';
import type { View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { log } from '@/relisten/util/logging';

const logger = log.extend('rewind-share');

/**
 * Captures the card on screen, without the story chrome, as a PNG at the
 * screen's full resolution and opens the share sheet. Failures are logged;
 * a cancelled share sheet is not a failure.
 */
export async function shareCard(target: RefObject<ComponentRef<typeof View> | null>) {
  if (!target.current) {
    return;
  }
  try {
    const uri = await captureRef(target, { format: 'png', result: 'tmpfile' });
    await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png' });
  } catch (error) {
    logger.warn(`Share failed: ${error instanceof Error ? error.name : 'unknown_error'}`);
  }
}
