import * as Sharing from 'expo-sharing';
import type { ComponentRef, RefObject } from 'react';
import { File, Paths } from 'expo-file-system';
import { PixelRatio, Platform, Share, type View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import { SHARE_FRAME } from '@/relisten/rewind/cards/card_kit';
import { log } from '@/relisten/util/logging';

const logger = log.extend('rewind-share');

export interface ShareDetails {
  /** Without an extension, e.g. "Relisten Rewind 2026 - Summary". */
  fileName: string;
  /** The text that travels with the image, ending in the link. */
  message: string;
}

/** A share frame's size in points, and the pixels it's captured at. */
export interface ShareFrameSize {
  pixelWidth: number;
  pixelHeight: number;
}

/**
 * Captures a card's share frame as a PNG (1080 × 1920 unless `size` says
 * otherwise) and opens the share
 * sheet. On iOS the message goes with the image, so Messages and Mail get the
 * text and link too (Instagram Stories takes only the image). Android's
 * share intent from Expo carries the file alone. Failures are logged; a
 * cancelled share sheet is not a failure.
 */
export async function shareCard(
  frame: RefObject<ComponentRef<typeof View> | null>,
  details: ShareDetails,
  size: ShareFrameSize = SHARE_FRAME
) {
  if (!frame.current) {
    return;
  }
  try {
    // iOS multiplies the requested size by the screen scale; Android doesn't.
    const scale = Platform.OS === 'ios' ? PixelRatio.get() : 1;
    const uri = await captureRef(frame, {
      format: 'png',
      result: 'tmpfile',
      width: size.pixelWidth / scale,
      height: size.pixelHeight / scale,
      fileName: details.fileName,
    });
    if (Platform.OS === 'ios') {
      // iOS ignores `fileName` and writes a UUID, which is the name people see.
      await Share.share({ url: renamed(uri, details.fileName), message: details.message });
    } else {
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: details.fileName });
    }
  } catch (error) {
    logger.warn(`Share failed: ${error instanceof Error ? error.name : 'unknown_error'}`);
  }
}

/** Moves a capture to `<name>.png` in the cache, replacing an earlier share of the same card. */
function renamed(uri: string, name: string): string {
  const target = new File(Paths.cache, `${name}.png`);
  if (target.exists) {
    target.delete();
  }
  new File(uri).move(target);
  return target.uri;
}
