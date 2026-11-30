import type { FileHandle } from 'expo-file-system';

const MAX_BOXES = 128;
// The iOS decoder must find the first media payload within this header limit.
const IOS_HEADER_LIMIT = 8 * 1024 * 1024;

/** Reads at most 16 bytes per top-level MP4 box, seeking to the next header. */
export async function isM4AContainer(
  file: FileHandle,
  size: number,
  requireFrontIndex: boolean
): Promise<boolean> {
  let offset = 0;
  let hasFileType = false;
  let hasMovie = false;
  let hasMedia = false;

  for (let boxes = 0; offset < size && boxes < MAX_BOXES; boxes++) {
    file.offset = offset;
    const bytes = await file.readBytes(16);
    if (bytes.length < 8) {
      return false;
    }

    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const size32 = header.getUint32(0);
    const headerSize = size32 === 1 ? 16 : 8;
    if (bytes.length < headerSize) {
      return false;
    }

    let boxSize = size32 || size - offset;
    if (size32 === 1) {
      boxSize = header.getUint32(8) * 0x1_0000_0000 + header.getUint32(12);
    }
    if (!Number.isSafeInteger(boxSize) || boxSize < headerSize || boxSize > size - offset) {
      return false;
    }

    const type = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
    if (type === 'ftyp') {
      const payloadSize = boxSize - headerSize;
      hasFileType = payloadSize >= 8 && payloadSize % 4 === 0;
    } else if (type === 'moov') {
      hasMovie = boxSize > headerSize;
    } else if (type === 'mdat') {
      if (!hasMedia && requireFrontIndex && (!hasMovie || offset + headerSize > IOS_HEADER_LIMIT)) {
        return false;
      }
      hasMedia ||= boxSize > headerSize;
    }

    offset += boxSize;
  }

  return offset === size && hasFileType && hasMovie && hasMedia;
}
