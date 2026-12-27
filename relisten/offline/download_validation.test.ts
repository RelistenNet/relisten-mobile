import { describe, expect, it, vi } from 'vitest';
import { validateCompletedDownloadResponse } from './download_validation';

const fs = vi.hoisted(() => ({
  stat: vi.fn(async () => ({ size: 8192 })),
  read: vi.fn(async () => Uint8Array.of(0xff, 0xfb, 0x90, 0x64)),
}));
vi.mock('react-native-blob-util', () => ({ default: { fs } }));
vi.mock('@/relisten/util/logging', () => ({ log: { extend: () => ({}) } }));

function validate(status: number, range: string, length: number) {
  const headers = { 'Content-Range': range, 'content-length': String(length) };
  return validateCompletedDownloadResponse({ status, headers }, '/cache/track');
}

describe('offline MP3 validation after a restart', () => {
  it('counts the assembled file when the last request returned only the tail', async () => {
    await expect(validate(206, 'bytes 6144-8191/8192', 2048)).resolves.toMatchObject({
      contentLength: 8192,
      downloadedBytes: 8192,
    });
  });

  it('accepts an already complete part when the server confirms its size', async () => {
    await expect(validate(416, 'bytes */8192', 0)).resolves.toMatchObject({
      downloadedBytes: 8192,
    });
    await expect(validate(416, 'bytes */9000', 0)).rejects.toThrow();
  });

  it.each([
    ['bytes 0-8191/9000', 8192],
    ['bytes 6144-8191/8192', 2047],
    ['bytes 8192-16383/16384', 8192],
  ])('rejects incomplete or inconsistent ranges (%s, %i bytes)', async (range, length) => {
    await expect(validate(206, range, length)).rejects.toThrow();
  });

  it('still checks the MP3 header on a complete transfer', async () => {
    fs.read.mockResolvedValueOnce(Uint8Array.of(60, 104, 116, 109, 108, 62));
    await expect(validate(200, '', 8192)).rejects.toMatchObject({ reason: 'invalidMp3Prefix' });
  });
});
