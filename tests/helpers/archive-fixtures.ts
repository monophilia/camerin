import { crc32, deflateRawSync, gzipSync } from "node:zlib";

export type ZipEntryInput = {
  readonly name: string;
  readonly data: Buffer;
  readonly method?: number;
  readonly host?: number;
  readonly mode?: number;
  readonly flags?: number;
  readonly payload?: Buffer;
  readonly declaredSize?: number;
};

export type TarEntryInput = {
  readonly name: string;
  readonly data?: Buffer;
  readonly typeflag?: string;
};

const UNIX_HOST = 3;
const LOCAL_EXTRA = Buffer.from([0x55, 0x54, 0x09, 0x00, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
const CENTRAL_EXTRA = Buffer.from([0x55, 0x54, 0x05, 0x00, 1, 0, 0, 0, 0]);
const TAR_BLOCK = 512;

const u16 = (value: number): Buffer => {
  const bytes = Buffer.alloc(2);
  bytes.writeUInt16LE(value);
  return bytes;
};

const u32 = (value: number): Buffer => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value >>> 0);
  return bytes;
};

type ZipPart = { readonly input: ZipEntryInput; readonly name: Buffer; readonly payload: Buffer; readonly local: Buffer };

const payloadOf = (input: ZipEntryInput): Buffer => input.payload ?? ((input.method ?? 8) === 8 ? deflateRawSync(input.data) : input.data);

const partOf = (input: ZipEntryInput): ZipPart => {
  const name = Buffer.from(input.name, "utf8");
  const payload = payloadOf(input);
  const local = Buffer.concat([
    u32(0x04034b50),
    u16(20),
    u16(input.flags ?? 0),
    u16(input.method ?? 8),
    u16(0),
    u16(0x21),
    u32(crc32(input.data)),
    u32(payload.length),
    u32(input.declaredSize ?? input.data.length),
    u16(name.length),
    u16(LOCAL_EXTRA.length),
    name,
    LOCAL_EXTRA,
    payload,
  ]);
  return { input, name, payload, local };
};

const externalAttributesOf = (input: ZipEntryInput): number => ((input.host ?? UNIX_HOST) === UNIX_HOST ? ((input.mode ?? 0o100644) << 16) >>> 0 : 0);

const centralOf = (part: ZipPart, offset: number): Buffer =>
  Buffer.concat([
    u32(0x02014b50),
    u16((part.input.host ?? UNIX_HOST) * 256 + 30),
    u16(20),
    u16(part.input.flags ?? 0),
    u16(part.input.method ?? 8),
    u16(0),
    u16(0x21),
    u32(crc32(part.input.data)),
    u32(part.payload.length),
    u32(part.input.declaredSize ?? part.input.data.length),
    u16(part.name.length),
    u16(CENTRAL_EXTRA.length),
    u16(0),
    u16(0),
    u16(0),
    u32(externalAttributesOf(part.input)),
    u32(offset),
    part.name,
    CENTRAL_EXTRA,
  ]);

export const buildZip = (inputs: readonly ZipEntryInput[]): Buffer => {
  const parts = inputs.map(partOf);
  const offsets = parts.map((_, index) => parts.slice(0, index).reduce((sum, part) => sum + part.local.length, 0));
  const body = Buffer.concat(parts.map((part) => part.local));
  const directory = Buffer.concat(parts.map((part, index) => centralOf(part, offsets[index] ?? 0)));
  const end = Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(parts.length), u16(parts.length), u32(directory.length), u32(body.length), u16(0)]);
  return Buffer.concat([body, directory, end]);
};

const tarBlockOf = (input: TarEntryInput): Buffer => {
  const data = input.data ?? Buffer.alloc(0);
  const header = Buffer.alloc(TAR_BLOCK);
  if (Buffer.byteLength(input.name) > 100) throw new Error("tar fixture: name is longer than 100 bytes");
  header.write(input.name, 0, 100, "utf8");
  header.write("0000644\0", 100, 8, "latin1");
  header.write("0000000\0", 108, 8, "latin1");
  header.write("0000000\0", 116, 8, "latin1");
  header.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124, 12, "latin1");
  header.write("00000000000\0", 136, 12, "latin1");
  header.write("        ", 148, 8, "latin1");
  header.write(input.typeflag ?? "0", 156, 1, "latin1");
  header.write("ustar\0", 257, 6, "latin1");
  header.write("00", 263, 2, "latin1");
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "latin1");
  return Buffer.concat([header, data, Buffer.alloc((TAR_BLOCK - (data.length % TAR_BLOCK)) % TAR_BLOCK)]);
};

export const buildTar = (inputs: readonly TarEntryInput[]): Buffer => Buffer.concat([...inputs.map(tarBlockOf), Buffer.alloc(TAR_BLOCK * 2)]);

export const buildTarGz = (inputs: readonly TarEntryInput[]): Buffer => gzipSync(buildTar(inputs));

export const noise = (length: number): Buffer => Buffer.from(Array.from({ length }, (_, index) => Math.imul(index + 1, 2654435761) >>> 24));
