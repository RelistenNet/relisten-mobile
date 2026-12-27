import { log } from '@/relisten/util/logging';
import ReactNativeBlobUtil, { ReactNativeBlobUtilResponseInfo } from 'react-native-blob-util';
import { isPassingMp3PrefixProbe, mp3PrefixProbe } from '@/relisten/offline/mp3_prefix_probe';

const logger = log.extend('offline');

const MIN_REASONABLE_MP3_DOWNLOAD_BYTES = 4 * 1024;
const MP3_PREFIX_SNIFF_BYTES = 512 * 1024;

export type DownloadMd5Status = 'missing' | 'matched' | 'mismatched' | 'hashError';

export interface DownloadValidationResult {
  downloadedBytes: number;
  contentLength?: number;
  contentType?: string;
  httpStatus?: number;
  prefixProbe: string;
}

export class OfflineDownloadValidationError extends Error {
  name = 'OfflineDownloadValidationError';

  constructor(
    readonly reason: string,
    message: string,
    readonly details: Record<string, string | number | undefined> = {}
  ) {
    super(message);
  }
}

export function stringifyDownloadError(error: unknown) {
  if (error instanceof OfflineDownloadValidationError) {
    return JSON.stringify({
      name: error.name,
      reason: error.reason,
      message: error.message,
      ...error.details,
    });
  }

  if (error instanceof Error) {
    return JSON.stringify({
      name: error.name,
      message: error.message,
    });
  }

  return JSON.stringify(error);
}

type ResponseInfo = Pick<ReactNativeBlobUtilResponseInfo, 'status' | 'headers'>;

function responseHeader(responseInfo: ResponseInfo, headerName: string) {
  const headers = responseInfo.headers ?? {};
  const normalizedHeaderName = headerName.toLowerCase();

  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== normalizedHeaderName || value === undefined || value === null) {
      continue;
    }

    return Array.isArray(value) ? String(value[0]) : String(value);
  }
}

function responseContentLength(responseInfo: ResponseInfo) {
  const rawContentLength = responseHeader(responseInfo, 'content-length');
  const contentLength = rawContentLength !== undefined ? Number(rawContentLength) : undefined;

  return Number.isFinite(contentLength) && contentLength !== undefined && contentLength >= 0
    ? contentLength
    : undefined;
}

// Blob Util checks that a resumed response starts at the saved offset. Its
// Content-Length covers only the tail. Verify the assembled file against the total.
function expectedFileSize(info: ResponseInfo) {
  const contentLength = responseContentLength(info);
  if (info.status === 200) return contentLength;

  const range = responseHeader(info, 'content-range')?.trim();
  if (info.status === 206) {
    const match = range?.match(/^bytes\s+(\d+)-(\d+)\/(\d+)$/i);
    if (match) {
      const [, start, end, total] = match.map(Number);
      if (
        Number.isSafeInteger(total) &&
        start <= end &&
        end + 1 === total &&
        (contentLength === undefined || contentLength === total - start)
      ) {
        return total;
      }
    }
  } else if (info.status === 416) {
    // The process can exit after the last byte but before the part file is moved.
    const total = Number(range?.match(/^bytes\s+\*\/(\d+)$/i)?.[1]);
    if (Number.isSafeInteger(total)) return total;
  } else {
    throw new OfflineDownloadValidationError(
      'httpStatus',
      `Downloaded audio request failed with HTTP ${info.status}`,
      { httpStatus: info.status, contentType: responseHeader(info, 'content-type'), contentLength }
    );
  }

  throw new OfflineDownloadValidationError(
    'partialContent',
    'Downloaded audio response did not account for the complete file',
    { httpStatus: info.status, contentLength, range }
  );
}

export async function validateCompletedDownloadResponse(
  responseInfo: ResponseInfo,
  path: string
): Promise<DownloadValidationResult> {
  const httpStatus = responseInfo.status;
  const contentLength = expectedFileSize(responseInfo);
  const contentType = responseHeader(responseInfo, 'content-type');

  const stat = await ReactNativeBlobUtil.fs.stat(path);
  const downloadedBytes = Math.floor(stat.size);

  if (downloadedBytes <= 0) {
    throw new OfflineDownloadValidationError('emptyFile', 'Downloaded audio file is empty', {
      httpStatus,
      contentType,
      contentLength,
      downloadedBytes,
    });
  }

  if (contentLength !== undefined && downloadedBytes !== contentLength) {
    throw new OfflineDownloadValidationError(
      'contentLengthMismatch',
      `Downloaded audio byte count ${downloadedBytes} did not match expected size ${contentLength}`,
      { httpStatus, contentType, contentLength, downloadedBytes }
    );
  }

  if (downloadedBytes < MIN_REASONABLE_MP3_DOWNLOAD_BYTES) {
    throw new OfflineDownloadValidationError(
      'tooSmall',
      `Downloaded audio file is too small: ${downloadedBytes} bytes`,
      { httpStatus, contentType, contentLength, downloadedBytes }
    );
  }

  const prefix = await ReactNativeBlobUtil.fs.read(path, {
    length: Math.min(downloadedBytes, MP3_PREFIX_SNIFF_BYTES),
    encoding: 'bytes',
  });
  const prefixProbe = mp3PrefixProbe(prefix, {
    prefixIsTruncated: prefix.length < downloadedBytes,
  });

  if (!isPassingMp3PrefixProbe(prefixProbe)) {
    throw new OfflineDownloadValidationError(
      'invalidMp3Prefix',
      `Downloaded audio prefix is not an MP3: ${prefixProbe}`,
      { httpStatus, contentType, contentLength, downloadedBytes, prefixProbe }
    );
  }

  return {
    downloadedBytes,
    contentLength,
    contentType,
    httpStatus,
    prefixProbe,
  };
}

export async function checkExpectedDownloadMd5(
  expectedMd5: string | undefined,
  path: string,
  sourceTrackUuid: string
): Promise<DownloadMd5Status> {
  if (!expectedMd5) {
    return 'missing';
  }

  try {
    const actualMd5 = await ReactNativeBlobUtil.fs.hash(path, 'md5');
    const md5Status =
      actualMd5.toLowerCase() === expectedMd5.toLowerCase() ? 'matched' : 'mismatched';

    if (md5Status === 'mismatched') {
      logger.warn(`Downloaded MP3 md5 mismatch; sourceTrack.uuid=${sourceTrackUuid}`);
    }

    return md5Status;
  } catch (error) {
    logger.warn(`Could not hash downloaded MP3; sourceTrack.uuid=${sourceTrackUuid}`, error);
    return 'hashError';
  }
}
