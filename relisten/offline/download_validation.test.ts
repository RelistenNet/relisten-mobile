import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
import { validateOfflineFile } from './download_validation';

const fixture = vi.hoisted(() => ({
  bytes: new Uint8Array(),
  bytesRead: 0,
  platform: { OS: 'ios' },
}));
vi.mock('react-native', () => ({ Platform: fixture.platform }));
vi.mock('react-native-blob-util', () => ({
  default: { fs: { stat: async () => ({ size: fixture.bytes.length }) } },
}));
vi.mock('@/relisten/util/logging', () => ({ log: { extend: () => ({ warn() {} }) } }));
vi.mock('expo-file-system', () => ({
  FileMode: { ReadOnly: 'readOnly' },
  File: class {
    open() {
      return {
        offset: 0,
        async readBytes(length: number) {
          const bytes = fixture.bytes.subarray(this.offset, this.offset + length);
          this.offset += bytes.length;
          fixture.bytesRead += bytes.length;
          return bytes;
        },
        close() {},
      };
    }
  },
}));

const m4a = new Uint8Array(
  readFileSync(
    new URL(
      '../../modules/relisten-audio-player/tools/GaplessMP3PlayerHarness/Tests/GaplessMP3PlayerTests/Fixtures/aac-split-a.m4a',
      import.meta.url
    )
  )
);

beforeEach(() => {
  fixture.bytesRead = 0;
  fixture.platform.OS = 'ios';
});

it('checks M4A without reading the whole downloaded file', async () => {
  fixture.bytes = m4a;

  await expect(validateOfflineFile('/tmp/track', {}, 'aac')).resolves.toMatchObject({
    downloadedBytes: m4a.length,
    prefixProbe: 'aac',
  });
  expect(fixture.bytesRead).toBeLessThan(256);
});

it.each([
  ['an HTML response', new TextEncoder().encode('<html>Access denied</html>')],
  ['a truncated media box', m4a.subarray(0, -1)],
] as const)('rejects %s even without an HTTP byte count', async (_description, bytes) => {
  fixture.bytes = bytes;

  await expect(validateOfflineFile('/tmp/track', {}, 'aac')).rejects.toMatchObject({
    reason: 'invalidM4AContainer',
  });
});

it('requires the movie index before the media on iOS only', async () => {
  const box = (type: string, payload: string) =>
    Buffer.concat([Buffer.from([0, 0, 0, 8 + payload.length]), Buffer.from(type + payload)]);
  fixture.bytes = new Uint8Array(
    Buffer.concat([box('ftyp', 'M4A \0\0\0\0'), box('mdat', 'data'), box('moov', 'index')])
  );

  await expect(validateOfflineFile('/tmp/track', {}, 'aac')).rejects.toMatchObject({
    reason: 'invalidM4AContainer',
  });

  fixture.platform.OS = 'android';
  await expect(validateOfflineFile('/tmp/track', {}, 'aac')).resolves.toMatchObject({
    prefixProbe: 'aac',
  });
});

it('checks a bounded MP3 prefix from the original download', async () => {
  fixture.bytes = new Uint8Array(1024 * 1024);
  fixture.bytes.set([0xff, 0xfb, 0x90, 0x64]);

  await expect(validateOfflineFile('/tmp/track', {}, 'mp3')).resolves.toMatchObject({
    prefixProbe: 'mpegHeader',
  });
  expect(fixture.bytesRead).toBeLessThanOrEqual(512 * 1024);
});
