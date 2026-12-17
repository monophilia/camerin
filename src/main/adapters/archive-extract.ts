import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { createGunzip, inflateRaw } from "node:zlib";
import type { ArchiveKind, Result } from "../../contract/types";

type Wanted = readonly { readonly entry: string; readonly file: string }[];
type Extracted = readonly { readonly file: string; readonly body: Buffer }[];
type Outcome = Result<true, "tts-install-archive" | "tts-install-disk">;

type ZipEntry = {
  readonly name: string;
  readonly madeBy: number;
  readonly flags: number;
  readonly method: number;
  readonly compressedSize: number;
  readonly size: number;
  readonly attributes: number;
  readonly localOffset: number;
};

type ZipDirectory = { readonly entries: readonly ZipEntry[]; readonly start: number };

type TarHeader = { readonly name: string; readonly size: number; readonly typeflag: number };

type Taker = (length: number, keep: boolean) => Promise<Buffer | null>;

const inflateRawAsync = promisify(inflateRaw);

const END_SIGNATURE = 0x06054b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const END_SIZE = 22;
const CENTRAL_SIZE = 46;
const LOCAL_SIZE = 30;
const MAX_COMMENT = 0xffff;
const MARKER_16 = 0xffff;
const MARKER_32 = 0xffffffff;
const ENCRYPTED_FLAGS = 0x2041;
const STORED = 0;
const DEFLATED = 8;
const UNIX_HOST = 3;
const FILE_TYPE_MASK = 0o170000;
const REGULAR_FILE = 0o100000;

const TAR_BLOCK = 512;
const TAR_REGULAR_TYPEFLAGS: readonly number[] = [0, 0x30];

const NOTHING = Buffer.alloc(0);

const findZipEnd = (zip: Buffer): number | undefined => {
  const last = zip.length - END_SIZE;
  const span = Math.min(last, MAX_COMMENT) + 1;
  return Array.from({ length: span }, (_, index) => last - index).find(
    (position) => zip.readUInt32LE(position) === END_SIGNATURE && position + END_SIZE + zip.readUInt16LE(position + 20) === zip.length,
  );
};

const readZipEntry = (zip: Buffer, position: number, limit: number): { readonly entry: ZipEntry; readonly next: number } | null => {
  if (position + CENTRAL_SIZE > limit || zip.readUInt32LE(position) !== CENTRAL_SIGNATURE) return null;
  const nameLength = zip.readUInt16LE(position + 28);
  const next = position + CENTRAL_SIZE + nameLength + zip.readUInt16LE(position + 30) + zip.readUInt16LE(position + 32);
  if (next > limit) return null;
  return {
    entry: {
      name: zip.toString("utf8", position + CENTRAL_SIZE, position + CENTRAL_SIZE + nameLength),
      madeBy: zip.readUInt16LE(position + 4),
      flags: zip.readUInt16LE(position + 8),
      method: zip.readUInt16LE(position + 10),
      compressedSize: zip.readUInt32LE(position + 20),
      size: zip.readUInt32LE(position + 24),
      attributes: zip.readUInt32LE(position + 38),
      localOffset: zip.readUInt32LE(position + 42),
    },
    next,
  };
};

const readZipDirectory = (zip: Buffer, end: number): ZipDirectory | null => {
  const total = zip.readUInt16LE(end + 10);
  const size = zip.readUInt32LE(end + 12);
  const start = zip.readUInt32LE(end + 16);
  const zip64 = total === MARKER_16 || size === MARKER_32 || start === MARKER_32 || (end >= 20 && zip.readUInt32LE(end - 20) === ZIP64_LOCATOR_SIGNATURE);
  const split = zip.readUInt16LE(end + 4) !== 0 || zip.readUInt16LE(end + 6) !== 0 || zip.readUInt16LE(end + 8) !== total;
  if (zip64 || split || start + size > end) return null;
  const entries: ZipEntry[] = [];
  const cursor = { current: start };
  while (entries.length < total) {
    const read = readZipEntry(zip, cursor.current, start + size);
    if (read === null) return null;
    entries.push(read.entry);
    cursor.current = read.next;
  }
  return { entries, start };
};

const isRegularZipEntry = (entry: ZipEntry): boolean =>
  entry.madeBy >> 8 === UNIX_HOST ? ((entry.attributes >>> 16) & FILE_TYPE_MASK) === REGULAR_FILE : !entry.name.endsWith("/");

const isReadableZipEntry = (entry: ZipEntry, maxEntryBytes: number): boolean =>
  isRegularZipEntry(entry) &&
  (entry.flags & ENCRYPTED_FLAGS) === 0 &&
  (entry.method === STORED || entry.method === DEFLATED) &&
  entry.compressedSize !== MARKER_32 &&
  entry.localOffset !== MARKER_32 &&
  entry.size <= maxEntryBytes;

const pickZipEntries = (directory: ZipDirectory, wanted: Wanted, maxEntryBytes: number): readonly ZipEntry[] | null => {
  const picked: ZipEntry[] = [];
  for (const { entry } of wanted) {
    const found = directory.entries.find((candidate) => candidate.name === entry);
    if (found === undefined || !isReadableZipEntry(found, maxEntryBytes)) return null;
    picked.push(found);
  }
  return picked;
};

const readZipBody = async (zip: Buffer, entry: ZipEntry, directoryStart: number, maxEntryBytes: number): Promise<Buffer | null> => {
  const at = entry.localOffset;
  if (at + LOCAL_SIZE > directoryStart || zip.readUInt32LE(at) !== LOCAL_SIGNATURE) return null;
  const from = at + LOCAL_SIZE + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28);
  const to = from + entry.compressedSize;
  if (to > directoryStart) return null;
  const payload = zip.subarray(from, to);
  const body = entry.method === DEFLATED ? await inflateRawAsync(payload, { maxOutputLength: maxEntryBytes }) : payload;
  return body.length === entry.size ? body : null;
};

const readZip = async (archive: string, wanted: Wanted, maxEntryBytes: number): Promise<Extracted | null> => {
  try {
    const zip = await readFile(archive);
    const end = findZipEnd(zip);
    const directory = end === undefined ? null : readZipDirectory(zip, end);
    const picked = directory === null ? null : pickZipEntries(directory, wanted, maxEntryBytes);
    if (directory === null || picked === null) return null;
    const extracted: { file: string; body: Buffer }[] = [];
    for (const [index, { file }] of wanted.entries()) {
      const entry = picked[index];
      const body = entry === undefined ? null : await readZipBody(zip, entry, directory.start, maxEntryBytes);
      if (body === null) return null;
      extracted.push({ file, body });
    }
    return extracted;
  } catch {
    return null;
  }
};

const createTaker = (source: AsyncIterator<Buffer>): Taker => {
  const rest: { current: Buffer } = { current: NOTHING };
  return async (length, keep) => {
    const parts: Buffer[] = [];
    const need = { current: length };
    while (need.current > 0) {
      const next = rest.current.length === 0 ? await source.next() : null;
      if (next?.done === true) return null;
      rest.current = next === null ? rest.current : next.value;
      const part = rest.current.subarray(0, need.current);
      rest.current = rest.current.subarray(part.length);
      need.current -= part.length;
      if (keep) parts.push(part);
    }
    return keep ? Buffer.concat(parts) : NOTHING;
  };
};

const octalOf = (field: Buffer): number | null => {
  const text = field.toString("latin1").replaceAll("\0", " ").trim();
  return /^[0-7]+$/.test(text) ? Number.parseInt(text, 8) : null;
};

const textOf = (field: Buffer): string => {
  const end = field.indexOf(0);
  return field.toString("utf8", 0, end === -1 ? field.length : end);
};

const sumOf = (bytes: Buffer): number => bytes.reduce((total, byte) => total + byte, 0);

const parseTarHeader = (block: Buffer): TarHeader | null => {
  const size = octalOf(block.subarray(124, 136));
  const checksum = sumOf(block) - sumOf(block.subarray(148, 156)) + 8 * 0x20;
  if (size === null || octalOf(block.subarray(148, 156)) !== checksum) return null;
  const prefix = block.toString("latin1", 257, 263) === "ustar\0" ? textOf(block.subarray(345, 500)) : "";
  const name = textOf(block.subarray(0, 100));
  return { name: prefix === "" ? name : `${prefix}/${name}`, size, typeflag: block[156] ?? 0 };
};

const takeTarBody = async (take: Taker, header: TarHeader, wanting: boolean, maxEntryBytes: number): Promise<Buffer | null> => {
  if (wanting && header.size > maxEntryBytes) return null;
  const data = await take(Math.ceil(header.size / TAR_BLOCK) * TAR_BLOCK, wanting);
  return data === null ? null : data.subarray(0, header.size);
};

const collectTar = async (source: AsyncIterator<Buffer>, wanted: Wanted, maxEntryBytes: number): Promise<Extracted | null> => {
  const take = createTaker(source);
  const found = new Map<string, Buffer>();
  while (!wanted.every(({ entry }) => found.has(entry))) {
    const block = await take(TAR_BLOCK, true);
    const header = block === null || sumOf(block) === 0 ? null : parseTarHeader(block);
    if (header === null) return null;
    const wanting = TAR_REGULAR_TYPEFLAGS.includes(header.typeflag) && !found.has(header.name) && wanted.some(({ entry }) => entry === header.name);
    const body = await takeTarBody(take, header, wanting, maxEntryBytes);
    if (body === null) return null;
    if (wanting) found.set(header.name, body);
  }
  return wanted.map(({ entry, file }) => ({ file, body: found.get(entry) ?? NOTHING }));
};

const readTar = async (archive: string, wanted: Wanted, maxEntryBytes: number): Promise<Extracted | null> => {
  const input = createReadStream(archive);
  const gunzip = createGunzip();
  input.on("error", (error) => gunzip.destroy(error));
  input.pipe(gunzip);
  try {
    return await collectTar(gunzip[Symbol.asyncIterator](), wanted, maxEntryBytes);
  } catch {
    return null;
  } finally {
    input.destroy();
    gunzip.destroy();
  }
};

const writeAll = async (targetDir: string, extracted: Extracted): Promise<boolean> => {
  try {
    for (const { file, body } of extracted) await writeFile(join(targetDir, file), body);
    return true;
  } catch {
    return false;
  }
};

export const extractEntries = async (archive: string, kind: ArchiveKind, entries: Wanted, targetDir: string, maxEntryBytes: number): Promise<Outcome> => {
  const extracted = kind === "zip" ? await readZip(archive, entries, maxEntryBytes) : await readTar(archive, entries, maxEntryBytes);
  if (extracted === null) return { ok: false, code: "tts-install-archive" };
  return (await writeAll(targetDir, extracted)) ? { ok: true, value: true } : { ok: false, code: "tts-install-disk" };
};
