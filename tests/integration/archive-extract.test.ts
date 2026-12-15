import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import type { ArchiveKind } from "../../src/contract/types";
import { extractEntries } from "../../src/main/adapters/archive-extract";
import { buildTarGz, buildZip, noise } from "../helpers/archive-fixtures";
import type { TarEntryInput, ZipEntryInput } from "../helpers/archive-fixtures";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Site = { readonly base: string; readonly target: string };

const site = (): Site => {
  const base = mkdtempSync(join(tmpdir(), "archive-extract-"));
  tempDirs.push(base);
  const target = join(base, "target");
  mkdirSync(target);
  return { base, target };
};

const store = (base: string, name: string, bytes: Buffer): string => {
  const path = join(base, name);
  writeFileSync(path, bytes);
  return path;
};

const bytesOf = (length: number): Buffer => Buffer.from(Array.from({ length }, (_, index) => (index * 7 + 13) % 251));

const sameBytes = (path: string, expected: Buffer): boolean => existsSync(path) && readFileSync(path).equals(expected);

const SPEECH = [{ entry: "speech", file: "speech" }];

const MAX_BYTES = 1_000_000;

const archiveOf = (kind: ArchiveKind, zipEntries: readonly ZipEntryInput[], tarEntries: readonly TarEntryInput[]): Buffer =>
  kind === "zip" ? buildZip(zipEntries) : buildTarGz(tarEntries);

describe("extractEntries", () => {
  it("ti-extract-zip: mac の配布物と同じ並びの zip（シンボリックリンク・deflate・無圧縮）から、名前を指定した speech だけを取り出す", async () => {
    const { base, target } = site();
    const original = bytesOf(60000);
    const archive = store(
      base,
      "speech.zip",
      buildZip([
        { name: "libspeech.dylib", data: Buffer.from("libspeech.4.dylib"), method: 0, mode: 0o120755 },
        { name: "speech", data: original, mode: 0o100755 },
        { name: "speech.h", data: Buffer.from("#pragma once\n"), method: 0 },
      ]),
    );

    const result = await extractEntries(archive, "zip", SPEECH, target, MAX_BYTES);

    expect({ ok: result.ok, files: readdirSync(target), same: sameBytes(join(target, "speech"), original) }).toEqual({
      ok: true,
      files: ["speech"],
      same: true,
    });
  });

  it("ti-extract-tar: 最上位フォルダの下の irodori-cpu を、契約の名前 irodori-cpu で取り出す（README.md などは書かない）", async () => {
    const { base, target } = site();
    const original = bytesOf(100003);
    const archive = store(
      base,
      "irodori-cpu.tar.gz",
      buildTarGz([
        { name: "irodori-cpu-0.1.7-linux-x64/", typeflag: "5" },
        { name: "irodori-cpu-0.1.7-linux-x64/README.md", data: Buffer.from("readme") },
        { name: "irodori-cpu-0.1.7-linux-x64/irodori-cpu", data: original },
      ]),
    );

    await extractEntries(archive, "tar.gz", [{ entry: "irodori-cpu-0.1.7-linux-x64/irodori-cpu", file: "irodori-cpu" }], target, MAX_BYTES);

    expect({ files: readdirSync(target), same: sameBytes(join(target, "irodori-cpu"), original) }).toEqual({ files: ["irodori-cpu"], same: true });
  });

  it.each<ArchiveKind>(["zip", "tar.gz"])(
    "ti-extract-slip: %s の ../evil と絶対パスの名前のエントリは、targetDir の外へ書かず、中には speech だけができる",
    async (kind) => {
      const { base, target } = site();
      const absolute = join(base, "abs", "evil");
      const names = ["../evil", absolute];
      const archive = store(
        base,
        "slip",
        archiveOf(
          kind,
          [...names.map((name) => ({ name, data: Buffer.from("evil") })), { name: "speech", data: Buffer.from("speech") }],
          [...names.map((name) => ({ name, data: Buffer.from("evil") })), { name: "speech", data: Buffer.from("speech") }],
        ),
      );

      await extractEntries(archive, kind, SPEECH, target, MAX_BYTES);

      expect({ outside: existsSync(join(base, "evil")) || existsSync(absolute), inside: readdirSync(target) }).toEqual({
        outside: false,
        inside: ["speech"],
      });
    },
  );

  it("ti-extract-bad: 要るエントリが無い・要るエントリがシンボリックリンク・壊れた書庫（先頭 100 バイトだけ）・zip でないファイルは、どれも tts-install-archive で何も書かない", async () => {
    const { base, target } = site();
    const intact = buildZip([
      { name: "speech", data: bytesOf(5000), mode: 0o100755 },
      { name: "speech.h", data: Buffer.from("#pragma once\n"), method: 0 },
    ]);
    const archives = [
      buildZip([{ name: "speech.h", data: Buffer.from("#pragma once\n"), method: 0 }]),
      buildZip([{ name: "speech", data: Buffer.from("libspeech.4.dylib"), method: 0, mode: 0o120755 }]),
      intact.subarray(0, 100),
      Buffer.from("これは zip ではありません。".repeat(20)),
    ];

    const codes = [];
    for (const [index, bytes] of archives.entries()) {
      const result = await extractEntries(store(base, `bad-${index}.zip`, bytes), "zip", SPEECH, target, MAX_BYTES);
      codes.push(result.ok ? "ok" : result.code);
    }

    expect({ codes, written: readdirSync(target).length }).toEqual({
      codes: ["tts-install-archive", "tts-install-archive", "tts-install-archive", "tts-install-archive"],
      written: 0,
    });
  });

  it("ti-extract-cap: 展開した大きさが上限ちょうど（1024）のエントリは取り出し、1025 バイトのエントリは tts-install-archive", async () => {
    const { base, target } = site();
    const atCapArchive = store(base, "at.zip", buildZip([{ name: "speech", data: Buffer.alloc(1024, 7) }]));
    const overCapArchive = store(base, "over.zip", buildZip([{ name: "speech", data: Buffer.alloc(1025, 7) }]));

    const atCap = await extractEntries(atCapArchive, "zip", SPEECH, target, 1024);
    const overCap = await extractEntries(overCapArchive, "zip", SPEECH, join(base, "over-target"), 1024);

    expect([atCap.ok, overCap]).toEqual([true, { ok: false, code: "tts-install-archive" }]);
  });

  it("ti-extract-zip-fat: 作成元が FAT（外部属性 0）の zip（Windows の配布物と同じ形）から speech.exe を取り出せる", async () => {
    const { base, target } = site();
    const original = bytesOf(30000);
    const archive = store(
      base,
      "windows.zip",
      buildZip([
        { name: "ggml-base.dll", data: bytesOf(2000), host: 0 },
        { name: "speech.exe", data: original, host: 0 },
      ]),
    );

    const result = await extractEntries(archive, "zip", [{ entry: "speech.exe", file: "speech.exe" }], target, MAX_BYTES);

    expect({ ok: result.ok, files: readdirSync(target), same: sameBytes(join(target, "speech.exe"), original) }).toEqual({
      ok: true,
      files: ["speech.exe"],
      same: true,
    });
  });

  it("ti-extract-zip: 対象でないエントリの中身が壊れていても読まないので、speech は取り出せる", async () => {
    const { base, target } = site();
    const original = bytesOf(4000);
    const archive = store(
      base,
      "broken-neighbor.zip",
      buildZip([
        { name: "libspeech.4.dylib", data: Buffer.from("x"), payload: Buffer.from("not a deflate stream") },
        { name: "speech", data: original, mode: 0o100755 },
      ]),
    );

    const result = await extractEntries(archive, "zip", SPEECH, target, MAX_BYTES);

    expect({ ok: result.ok, same: sameBytes(join(target, "speech"), original) }).toEqual({ ok: true, same: true });
  });

  it("ti-extract-zip: 複数のエントリを契約の file の名前で書き、1 つでも無ければ見つかった分も書かない", async () => {
    const { base, target } = site();
    const first = bytesOf(3000);
    const second = bytesOf(70);
    const archive = store(
      base,
      "windows.zip",
      buildZip([
        { name: "bin/speech.exe", data: first, host: 0 },
        { name: "speech.dll", data: second, host: 0 },
      ]),
    );
    const wanted = [
      { entry: "bin/speech.exe", file: "speech.exe" },
      { entry: "speech.dll", file: "speech.dll" },
    ];

    const present = await extractEntries(archive, "zip", wanted, target, MAX_BYTES);
    const written = readdirSync(target).toSorted();
    const emptied = join(base, "missing-one");
    mkdirSync(emptied);
    const absent = await extractEntries(archive, "zip", [...wanted, { entry: "ggml.dll", file: "ggml.dll" }], emptied, MAX_BYTES);

    expect({ present: present.ok, written, firstSame: sameBytes(join(target, "speech.exe"), first), absent, leftover: readdirSync(emptied) }).toEqual({
      present: true,
      written: ["speech.dll", "speech.exe"],
      firstSame: true,
      absent: { ok: false, code: "tts-install-archive" },
      leftover: [],
    });
  });

  it.each<ArchiveKind>(["zip", "tar.gz"])("ti-extract-zip: %s の書き込み先のフォルダが無ければ tts-install-disk", async (kind) => {
    const { base } = site();
    const archive = store(
      base,
      "archive",
      archiveOf(kind, [{ name: "speech", data: Buffer.from("speech") }], [{ name: "speech", data: Buffer.from("speech") }]),
    );

    const result = await extractEntries(archive, kind, SPEECH, join(base, "no-such-dir"), MAX_BYTES);

    expect(result).toEqual({ ok: false, code: "tts-install-disk" });
  });

  it("ti-extract-tar: typeflag が空（NUL）のエントリも通常のファイルとして取り出す", async () => {
    const { base, target } = site();
    const archive = store(base, "nul.tar.gz", buildTarGz([{ name: "irodori-cpu", data: Buffer.from("binary"), typeflag: "\0" }]));

    const result = await extractEntries(archive, "tar.gz", [{ entry: "irodori-cpu", file: "irodori-cpu" }], target, MAX_BYTES);

    expect({ ok: result.ok, files: readdirSync(target) }).toEqual({ ok: true, files: ["irodori-cpu"] });
  });

  const zipWith = (entry: ZipEntryInput): Buffer => buildZip([{ name: "speech.h", data: Buffer.from("h"), method: 0 }, entry]);

  const withZip64Locator = (zip: Buffer): Buffer => {
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    return Buffer.concat([zip.subarray(0, zip.length - 22), locator, zip.subarray(zip.length - 22)]);
  };

  const withZip64Marker = (zip: Buffer): Buffer => {
    const marked = Buffer.from(zip);
    marked.writeUInt32LE(0xffffffff, zip.length - 22 + 16);
    return marked;
  };

  const tarWith = (...entries: readonly TarEntryInput[]): Buffer => buildTarGz([{ name: "dir/", typeflag: "5" }, ...entries]);

  const BAD_ARCHIVES: readonly { readonly name: string; readonly kind: ArchiveKind; readonly archive: Buffer; readonly entry?: string }[] = [
    { name: "zip: 暗号化されたエントリ", kind: "zip", archive: zipWith({ name: "speech", data: bytesOf(500), flags: 1 }) },
    { name: "zip: zip64 の印（中央ディレクトリの位置が 0xFFFFFFFF）", kind: "zip", archive: withZip64Marker(zipWith({ name: "speech", data: bytesOf(500) })) },
    { name: "zip: zip64 の末尾の目印", kind: "zip", archive: withZip64Locator(zipWith({ name: "speech", data: bytesOf(500) })) },
    { name: "zip: 未対応の圧縮方式（12）", kind: "zip", archive: zipWith({ name: "speech", data: bytesOf(500), method: 12 }) },
    { name: "zip: 作成元が FAT で名前が / で終わるエントリ", kind: "zip", archive: zipWith({ name: "speech/", data: Buffer.alloc(0), method: 0, host: 0 }), entry: "speech/" },
    { name: "zip: UNIX のモードがフォルダのエントリ", kind: "zip", archive: zipWith({ name: "speech", data: Buffer.alloc(0), method: 0, mode: 0o040755 }) },
    { name: "zip: 作成元が UNIX でモードが 0 のエントリ", kind: "zip", archive: zipWith({ name: "speech", data: bytesOf(500), mode: 0 }) },
    { name: "zip: deflate として読めない中身", kind: "zip", archive: zipWith({ name: "speech", data: bytesOf(500), payload: Buffer.from("garbage") }) },
    { name: "zip: 中央ディレクトリの大きさと実際の中身が違う", kind: "zip", archive: zipWith({ name: "speech", data: bytesOf(500), declaredSize: 10 }) },
    { name: "tar.gz: 要るエントリが無い", kind: "tar.gz", archive: tarWith({ name: "dir/README.md", data: Buffer.from("readme") }), entry: "dir/irodori-cpu" },
    { name: "tar.gz: 要るエントリがシンボリックリンク", kind: "tar.gz", archive: tarWith({ name: "dir/irodori-cpu", typeflag: "2" }), entry: "dir/irodori-cpu" },
    { name: "tar.gz: 要る名前がフォルダ", kind: "tar.gz", archive: tarWith({ name: "dir/irodori-cpu", typeflag: "5" }), entry: "dir/irodori-cpu" },
    { name: "tar.gz: 壊れた書庫（先頭 100 バイトだけ）", kind: "tar.gz", archive: buildTarGz([{ name: "speech", data: noise(4000) }]).subarray(0, 100), entry: "speech" },
    { name: "tar.gz: gzip でないファイル", kind: "tar.gz", archive: Buffer.from("plain text".repeat(100)), entry: "speech" },
    { name: "tar.gz: tar として読めない gzip", kind: "tar.gz", archive: gzipSync(Buffer.from("not a tar".repeat(200))), entry: "speech" },
  ];

  it.each(BAD_ARCHIVES)("ti-extract-bad: $name は tts-install-archive で何も書かない", async ({ kind, archive, entry }) => {
    const { base, target } = site();

    const result = await extractEntries(store(base, "bad", archive), kind, [{ entry: entry ?? "speech", file: "speech" }], target, MAX_BYTES);

    expect({ result, written: readdirSync(target).length }).toEqual({ result: { ok: false, code: "tts-install-archive" }, written: 0 });
  });

  const CAP_ARCHIVES: readonly { readonly name: string; readonly kind: ArchiveKind; readonly build: (size: number) => Buffer }[] = [
    { name: "zip（deflate）", kind: "zip", build: (size) => buildZip([{ name: "speech", data: Buffer.alloc(size, 7) }]) },
    { name: "zip（無圧縮）", kind: "zip", build: (size) => buildZip([{ name: "speech", data: Buffer.alloc(size, 7), method: 0 }]) },
    { name: "tar.gz", kind: "tar.gz", build: (size) => buildTarGz([{ name: "speech", data: Buffer.alloc(size, 7) }]) },
  ];

  it.each(CAP_ARCHIVES)("ti-extract-cap: $name でも、上限ちょうどは取り出し、1 バイト超えは tts-install-archive", async ({ kind, build }) => {
    const { base, target } = site();

    const atCap = await extractEntries(store(base, "at", build(1024)), kind, SPEECH, target, 1024);
    const overCap = await extractEntries(store(base, "over", build(1025)), kind, SPEECH, join(base, "over-target"), 1024);

    expect([atCap.ok, overCap]).toEqual([true, { ok: false, code: "tts-install-archive" }]);
  });

  it("ti-extract-cap: 中央ディレクトリが小さい大きさを名乗っても、展開した量が上限を超えたら止めて何も書かない", async () => {
    const { base, target } = site();
    const archive = store(base, "liar.zip", buildZip([{ name: "speech", data: Buffer.alloc(100000, 7), declaredSize: 10 }]));

    const result = await extractEntries(archive, "zip", SPEECH, target, 1024);

    expect({ result, written: readdirSync(target).length }).toEqual({ result: { ok: false, code: "tts-install-archive" }, written: 0 });
  });
});
