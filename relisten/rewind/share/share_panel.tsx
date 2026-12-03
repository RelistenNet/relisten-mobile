import * as Sharing from 'expo-sharing';
import { useRef, useState } from 'react';
import { ActivityIndicator, PixelRatio, Pressable, StyleSheet, Text, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';
import type { RewindStats } from '@/relisten/rewind/compute_rewind';
import {
  CassetteInsertImage,
  SHARE_LAYOUT,
  SHARE_PIXELS,
  TicketStubImage,
  type ShareImageRef,
} from '@/relisten/rewind/share/share_images';
import { log } from '@/relisten/util/logging';

const logger = log.extend('rewind-share');
const PREVIEW_SCALE = 0.42;

/**
 * The two share images side by side at preview size, each with a Share
 * button that captures it as a 1080 × 1920 PNG and opens the share sheet.
 */
export function SharePanel({ stats }: { stats: RewindStats }) {
  const ticketRef = useRef<ShareImageRef>(null);
  const cassetteRef = useRef<ShareImageRef>(null);

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Share your {stats.year}</Text>
      <View style={styles.row}>
        <ShareablePreview label="Ticket" captureTarget={ticketRef}>
          <TicketStubImage ref={ticketRef} stats={stats} />
        </ShareablePreview>
        <ShareablePreview label="Cassette" captureTarget={cassetteRef}>
          <CassetteInsertImage ref={cassetteRef} stats={stats} />
        </ShareablePreview>
      </View>
    </View>
  );
}

function ShareablePreview({
  label,
  captureTarget,
  children,
}: {
  label: string;
  captureTarget: React.RefObject<ShareImageRef | null>;
  children: React.ReactNode;
}) {
  const [sharing, setSharing] = useState(false);

  const share = async () => {
    if (!captureTarget.current || sharing) {
      return;
    }
    setSharing(true);
    await shareImage(captureTarget);
    setSharing(false);
  };

  return (
    <View style={styles.preview}>
      <View style={styles.previewClip}>
        {/* Laid out at full share size and scaled down; the capture uses the unscaled view. */}
        <View style={styles.previewScaled}>{children}</View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Share ${label.toLowerCase()} image`}
        onPress={share}
        style={styles.button}
      >
        {sharing ? (
          <ActivityIndicator color="#001d24" />
        ) : (
          <Text style={styles.buttonText}>Share {label}</Text>
        )}
      </Pressable>
    </View>
  );
}

/** Captures the image as a 1080 × 1920 PNG and opens the share sheet. Failures are logged. */
async function shareImage(target: React.RefObject<ShareImageRef | null>) {
  try {
    // view-shot multiplies width and height by the screen's pixel ratio.
    const uri = await captureRef(target, {
      format: 'png',
      result: 'tmpfile',
      width: SHARE_PIXELS.width / PixelRatio.get(),
      height: SHARE_PIXELS.height / PixelRatio.get(),
    });
    await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png' });
  } catch (error) {
    logger.warn(`Share failed: ${error instanceof Error ? error.name : 'unknown_error'}`);
  }
}

const styles = StyleSheet.create({
  panel: {
    flex: 1,
    backgroundColor: '#001d24',
    paddingTop: 150,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  title: {
    color: '#e9fbff',
    fontSize: 32,
    fontWeight: '900',
    marginBottom: 24,
  },
  row: {
    flexDirection: 'row',
    gap: 16,
  },
  preview: {
    alignItems: 'center',
    gap: 14,
  },
  previewClip: {
    width: SHARE_LAYOUT.width * PREVIEW_SCALE,
    height: SHARE_LAYOUT.height * PREVIEW_SCALE,
    overflow: 'hidden',
    borderRadius: 10,
  },
  previewScaled: {
    width: SHARE_LAYOUT.width,
    height: SHARE_LAYOUT.height,
    transform: [
      { translateX: (-SHARE_LAYOUT.width * (1 - PREVIEW_SCALE)) / 2 },
      { translateY: (-SHARE_LAYOUT.height * (1 - PREVIEW_SCALE)) / 2 },
      { scale: PREVIEW_SCALE },
    ],
  },
  button: {
    backgroundColor: '#3cdbff',
    borderRadius: 22,
    paddingHorizontal: 18,
    height: 44,
    minWidth: 130,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    color: '#001d24',
    fontWeight: '800',
    fontSize: 15,
  },
});
