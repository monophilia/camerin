import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createTtsInstallFiles } from "../../src/main/adapters/tts-install-files";
import { buildZip } from "../helpers/archive-fixtures";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Site = { readonly base: string; readonly rootDir: string };

const site = (): Site => {
  const base = mkdtempSync(join(tmpdir(), "tts-install-files-"));
  tempDirs.push(base);
  const rootDir = join(base, "tts");
  mkdirSync(rootDir);
  return { base, rootDir };
};

const plant = (dir: string, names: readonly string[]): void => {
  mkdirSync(dir, { recursive: true });
  for (const name of names) writeFileSync(join(dir, name), name);
};

const ABC_SHA256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

describe("createTtsInstallFiles", () => {
  it("ti-files-basics: sha256 が既知の値を返し、markExecutable の後に実行の許可が付き、freeBytes が正の数を返す", async () => {
    const { rootDir } = site();
    const files = createTtsInstallFiles(rootDir);
    const file = join(rootDir, "abc.bin");
    writeFileSync(file, "abc", { mode: 0o644 });

    const sha = await files.sha256(file);
    await files.markExecutable(file);
    const free = await files.freeBytes(rootDir);

    expect({ sha, executable: (statSync(file).mode & 0o111) !== 0, free: (free ?? 0) > 0 }).toEqual({ sha: ABC_SHA256, executable: true, free: true });
  });

  it("ti-files-remove-scope: remove は rootDir の下のフォルダを消し、rootDir の外のパス（../ を含むパスと隣のフォルダ）は消さずに false を返す", async () => {
    const { base, rootDir } = site();
    const files = createTtsInstallFiles(rootDir);
    const insideDir = join(rootDir, "runtime");
    const outsideDir = join(base, "outside");
    const neighborDir = `${rootDir}-neighbor`;
    plant(insideDir, ["speech"]);
    plant(outsideDir, ["keep.txt"]);
    plant(neighborDir, ["keep.txt"]);

    const results = [await files.remove(insideDir), await files.remove(`${rootDir}/../outside`), await files.remove(neighborDir)];

    expect({
      inside: existsSync(insideDir),
      results,
      outsideKept: existsSync(join(outsideDir, "keep.txt")) && existsSync(join(neighborDir, "keep.txt")),
    }).toEqual({ inside: false, results: [true, false, false], outsideKept: true });
  });

  it("ti-files-replace-dir: rename は、移す先に中身の在るフォルダが在っても置き換える（前の中身は残らない）", async () => {
    const { rootDir } = site();
    const files = createTtsInstallFiles(rootDir);
    const runtimeDir = join(rootDir, "runtime");
    const stageDir = join(rootDir, "runtime.tmp");
    plant(runtimeDir, ["old-a", "old-b"]);
    plant(stageDir, ["speech"]);

    const ok = await files.rename(stageDir, runtimeDir);

    expect({ ok, files: existsSync(runtimeDir) ? readdirSync(runtimeDir) : [] }).toEqual({ ok: true, files: ["speech"] });
  });

  it("ti-files-replace-dir: rename は、移す先のファイルを置き換え、移す元が無ければ false を返して移す先を消さない", async () => {
    const { rootDir } = site();
    const files = createTtsInstallFiles(rootDir);
    const partial = join(rootDir, "model.gguf.part");
    const model = join(rootDir, "model.gguf");
    const runtimeDir = join(rootDir, "runtime");
    writeFileSync(partial, "new");
    writeFileSync(model, "old");
    plant(runtimeDir, ["speech"]);

    const replacedFile = await files.rename(partial, model);
    const missingSource = await files.rename(join(rootDir, "no-such-stage"), runtimeDir);

    expect({ replacedFile, model: readFileSync(model, "utf8"), partialKept: existsSync(partial), missingSource, runtime: readdirSync(runtimeDir) }).toEqual({
      replacedFile: true,
      model: "new",
      partialKept: false,
      missingSource: false,
      runtime: ["speech"],
    });
  });

  it("ti-files-basics: exists・size・readText・ensureDir は、在るものは値を返し、無いもの・大きすぎるものは false か null を返す", async () => {
    const { rootDir } = site();
    const files = createTtsInstallFiles(rootDir);
    const file = join(rootDir, "SHA256SUMS");
    const dir = join(rootDir, "a", "b");
    writeFileSync(file, "abc");

    const observed = {
      exists: [await files.exists(file), await files.exists(join(rootDir, "none"))],
      size: [await files.size(file), await files.size(join(rootDir, "none")), await files.size(rootDir)],
      text: [await files.readText(file, 3), await files.readText(file, 2), await files.readText(join(rootDir, "none"), 3)],
      missing: [await files.sha256(join(rootDir, "none")), await files.freeBytes(join(rootDir, "none"))],
      ensured: [await files.ensureDir(dir), existsSync(dir), await files.ensureDir(dir)],
    };

    expect(observed).toEqual({
      exists: [true, false],
      size: [3, null, null],
      text: ["abc", null, null],
      missing: [null, null],
      ensured: [true, true, true],
    });
  });

  it("ti-files-basics: markExecutable は、無いファイルには false を返し、win32 では何もしないで true を返す", async () => {
    const { rootDir } = site();
    const file = join(rootDir, "speech.exe");
    writeFileSync(file, "exe", { mode: 0o644 });

    const missing = await createTtsInstallFiles(rootDir).markExecutable(join(rootDir, "none"));
    const onWindows = await createTtsInstallFiles(rootDir, "win32").markExecutable(file);

    expect({ missing, onWindows, mode: statSync(file).mode & 0o777 }).toEqual({ missing: false, onWindows: true, mode: 0o644 });
  });

  it("ti-files-basics: extract は rootDir の下の targetDir へ、契約の file の名前で書く", async () => {
    const { rootDir } = site();
    const files = createTtsInstallFiles(rootDir);
    const archive = join(rootDir, "runtime.zip");
    const stageDir = join(rootDir, "runtime.tmp");
    writeFileSync(archive, buildZip([{ name: "speech", data: Buffer.from("speech") }]));
    mkdirSync(stageDir);

    const result = await files.extract(archive, "zip", [{ entry: "speech", file: "speech" }], stageDir, 1024);

    expect({ ok: result.ok, files: readdirSync(stageDir) }).toEqual({ ok: true, files: ["speech"] });
  });

  it("ti-files-remove-scope: rootDir 自身と無いパスの扱い。rootDir は消さず、無いパスは消えた状態なので true を返す", async () => {
    const { rootDir } = site();
    const files = createTtsInstallFiles(rootDir);

    const results = [await files.remove(rootDir), await files.remove(join(rootDir, "none"))];

    expect({ results, rootKept: existsSync(rootDir) }).toEqual({ results: [false, true], rootKept: true });
  });

  it("ti-files-remove-scope: 書き込み系（ensureDir・rename・markExecutable・extract）も、rootDir の外のパスは何も変えずに拒む", async () => {
    const { base, rootDir } = site();
    const files = createTtsInstallFiles(rootDir);
    const outsideDir = join(base, "outside");
    const outsideFile = join(outsideDir, "tool");
    const insideFile = join(rootDir, "tool");
    plant(outsideDir, ["tool"]);
    writeFileSync(insideFile, "inside", { mode: 0o644 });
    const archive = join(rootDir, "runtime.zip");
    writeFileSync(archive, buildZip([{ name: "speech", data: Buffer.from("speech") }]));

    const results = {
      ensureDir: await files.ensureDir(join(outsideDir, "new")),
      renameOut: await files.rename(insideFile, join(outsideDir, "moved")),
      renameIn: await files.rename(outsideFile, join(rootDir, "moved")),
      markExecutable: await files.markExecutable(outsideFile),
      extract: await files.extract(archive, "zip", [{ entry: "speech", file: "speech" }], outsideDir, 1024),
    };

    expect({ results, outside: readdirSync(outsideDir).toSorted(), insideKept: existsSync(insideFile), outsideMode: statSync(outsideFile).mode & 0o111 }).toEqual({
      results: { ensureDir: false, renameOut: false, renameIn: false, markExecutable: false, extract: { ok: false, code: "tts-install-disk" } },
      outside: ["tool"],
      insideKept: true,
      outsideMode: 0,
    });
  });
});
