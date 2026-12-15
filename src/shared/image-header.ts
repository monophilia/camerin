export type ImageHeader =
  | { readonly kind: "png"; readonly width: number; readonly height: number; readonly bitDepth: number; readonly colorType: number }
  | { readonly kind: "jpeg"; readonly width: number; readonly height: number };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IHDR_TYPE = [0x49, 0x48, 0x44, 0x52];
const IHDR_TYPE_OFFSET = 12;
const PNG_HEADER_BYTES = 26;

const JPEG_SOI = [0xff, 0xd8];
const SEGMENT_PREFIX = 0xff;
const START_OF_FRAME_MARKERS = [0xc0, 0xc1, 0xc2];
const SEGMENT_HEAD_BYTES = 4;
const FRAME_DIMENSIONS_END = 9;

const hasBytesAt = (bytes: Uint8Array, expected: readonly number[], offset: number): boolean =>
  expected.every((byte, index) => bytes[offset + index] === byte);

const readPng = (bytes: Uint8Array): ImageHeader | null => {
  if (bytes.byteLength < PNG_HEADER_BYTES || !hasBytesAt(bytes, PNG_SIGNATURE, 0) || !hasBytesAt(bytes, IHDR_TYPE, IHDR_TYPE_OFFSET)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { kind: "png", width: view.getUint32(16), height: view.getUint32(20), bitDepth: view.getUint8(24), colorType: view.getUint8(25) };
};

const readJpegFrom = (view: DataView, offset: number): ImageHeader | null => {
  if (offset + SEGMENT_HEAD_BYTES > view.byteLength || view.getUint8(offset) !== SEGMENT_PREFIX) return null;
  if (!START_OF_FRAME_MARKERS.includes(view.getUint8(offset + 1))) return readJpegFrom(view, offset + 2 + view.getUint16(offset + 2));
  return offset + FRAME_DIMENSIONS_END > view.byteLength
    ? null
    : { kind: "jpeg", height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
};

const readJpeg = (bytes: Uint8Array): ImageHeader | null =>
  hasBytesAt(bytes, JPEG_SOI, 0) ? readJpegFrom(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), JPEG_SOI.length) : null;

export const readImageHeader = (bytes: Uint8Array): ImageHeader | null => readPng(bytes) ?? readJpeg(bytes);
