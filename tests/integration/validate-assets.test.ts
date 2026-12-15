import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { validateAssets } from "../../scripts/validate-assets";
import { ASSET_PATHS, DEFAULT_MODEL, MODEL_CATALOG, MODEL_FILES, MODEL_LIMITS } from "../../src/contract/types";
import type { Json } from "../../src/contract/types";
import { parseVoiceManifest } from "../../src/shared/guards/voice";
import { readImageHeader } from "../../src/shared/image-header";
import { materializeFixtureModel } from "../helpers/model-fixtures";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const scriptPath = join(repoRoot, "scripts/validate-assets.ts");
const bundledAssets = join(repoRoot, "assets");
const defaultModelDir = join(bundledAssets, MODEL_CATALOG.builtinDir, DEFAULT_MODEL.id);
const defaultModelRelative = `assets/${MODEL_CATALOG.builtinDir}/${DEFAULT_MODEL.id}`;

const tempRoots: string[] = [];

const makeTempDir = (): string => {
  const directory = mkdtempSync(join(tmpdir(), "validate-assets-"));
  tempRoots.push(directory);
  return directory;
};

const modelsDirOf = (assetRoot: string): string => join(assetRoot, MODEL_CATALOG.builtinDir);

const makeAssetRoot = (): string => {
  const assetRoot = makeTempDir();
  mkdirSync(modelsDirOf(assetRoot));
  mkdirSync(join(assetRoot, dirname(ASSET_PATHS.defaultBackground)));
  copyFileSync(join(bundledAssets, ASSET_PATHS.defaultBackground), join(assetRoot, ASSET_PATHS.defaultBackground));
  return assetRoot;
};

const addDefaultModel = (assetRoot: string): string => {
  const folder = join(modelsDirOf(assetRoot), DEFAULT_MODEL.id);
  cpSync(defaultModelDir, folder, { recursive: true });
  return folder;
};

const CLI_TIMEOUT_MS = 20_000;

const runCli = (args: readonly string[], cwd: string = repoRoot, timeout: number = CLI_TIMEOUT_MS) => {
  const result = spawnSync("bun", [scriptPath, ...args], { encoding: "utf8", cwd, timeout });
  return { exitCode: result.status, stderr: result.stderr };
};

const makeNamedPipe = (path: string): void => {
  expect(spawnSync("mkfifo", [path]).status).toBe(0);
};

const fileKindsOf = async (assetRoot: string): Promise<readonly (readonly string[])[]> =>
  (await validateAssets(assetRoot)).map(({ violation: { file, kind } }) => [file, kind]);

const u16 = (value: number): readonly number[] => [value >> 8, value & 0xff];

const u32 = (value: number): readonly number[] => [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];

const pngBytes = (width: number, height: number, bitDepth: number, colorType: number): Uint8Array =>
  Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...u32(13), 0x49, 0x48, 0x44, 0x52,
    ...u32(width), ...u32(height), bitDepth, colorType, 0, 0, 0,
    0, 0, 0, 0,
  ]);

const jpegBytes = (width: number, height: number, startOfFrame: number): Uint8Array =>
  Uint8Array.from([
    0xff, 0xd8,
    0xff, 0xe0, ...u16(16), 0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0,
    0xff, startOfFrame, ...u16(17), 8, ...u16(height), ...u16(width), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
  ]);

const EMPTY_SEGMENT = [0xff, 0xe0, 0x00, 0x02];

const chainedJpegBytes = (segments: number): Uint8Array =>
  Uint8Array.from([0xff, 0xd8, ...Array.from({ length: segments }, () => EMPTY_SEGMENT).flat()]);

afterAll(() => {
  for (const directory of tempRoots) rmSync(directory, { recursive: true, force: true });
});

describe("画像のヘッダーの読み取り", () => {
  it("ti-image-header: PNG と JPEG のヘッダーから、形式・幅・高さ・カラータイプを読む", () => {
    const png = readImageHeader(pngBytes(4, 2, 8, 6));
    const jpeg = readImageHeader(jpegBytes(8, 6, 0xc0));

    expect([png, jpeg]).toEqual([
      { kind: "png", width: 4, height: 2, bitDepth: 8, colorType: 6 },
      { kind: "jpeg", width: 8, height: 6 },
    ]);
    expect([0xc1, 0xc2].map((startOfFrame) => readImageHeader(jpegBytes(8, 6, startOfFrame)))).toEqual([
      { kind: "jpeg", width: 8, height: 6 },
      { kind: "jpeg", width: 8, height: 6 },
    ]);
  });

  it("ti-image-header-broken: PNG でも JPEG でもないバイト列と、途中で終わるバイト列は null", () => {
    const text = new TextEncoder().encode("not an image");
    const truncated = pngBytes(4, 2, 8, 6).slice(0, 20);

    expect([readImageHeader(text), readImageHeader(truncated)]).toEqual([null, null]);
    expect(readImageHeader(jpegBytes(8, 6, 0xc0).slice(0, 25))).toBeNull();
  });
});

describe("モデルのフォルダとアセットの根の検査", () => {
  it("ti-validate-root: 単体のモデルのフォルダ（assets/models/violet-gothic）は exit 0 で標準エラーが空", () => {
    const result = runCli([defaultModelRelative]);

    expect([result.exitCode, result.stderr]).toEqual([0, ""]);
  });

  it("ti-validate-root: 末尾の / も . も同じモデルとして調べ、アセットの根も exit 0 で標準エラーが空", () => {
    const trailingSlash = runCli([`${defaultModelRelative}/`]);
    const currentFolder = runCli(["."], defaultModelDir);
    const assetRoot = runCli(["assets"]);

    expect([trailingSlash, currentFolder, assetRoot].map(({ exitCode, stderr }) => [exitCode, stderr])).toEqual([
      [0, ""],
      [0, ""],
      [0, ""],
    ]);
  });

  it("ti-validate-broken: 画像が欠けたモデルのフォルダは exit 1 で、モデルの名前・file・kind の行を標準エラーに書く", async () => {
    const folder = await materializeFixtureModel("broken-missing-image", makeTempDir());

    const missing = runCli([folder]);

    expect([missing.exitCode, missing.stderr]).toEqual([1, expect.stringContaining("broken-missing-image parts/face_base.png file-missing")]);
  });

  it("ti-validate-broken: モデルが 1 つも無いアセットの根は exit 1 で、models file-missing の行を書く", () => {
    const empty = runCli([makeAssetRoot()]);

    expect([empty.exitCode, empty.stderr]).toEqual([1, expect.stringContaining("models file-missing")]);
  });

  it("ti-validate-broken: 引数が無い、フォルダでない、存在しない場合は exit 2 で、使い方を標準エラーに書く", () => {
    const file = join(makeTempDir(), "note.txt");
    writeFileSync(file, "");

    const runs = [runCli([]), runCli([file]), runCli([join(makeTempDir(), "absent")])];

    expect(runs.map(({ exitCode }) => exitCode)).toEqual([2, 2, 2]);
    expect(runs.map(({ stderr }) => stderr !== "")).toEqual([true, true, true]);
  });

  it("ti-validate-walk: アセットの根は models の直下のフォルダをすべて調べ、. で始まるフォルダとファイルは調べない", async () => {
    const assetRoot = makeAssetRoot();
    await materializeFixtureModel("mini-costume", modelsDirOf(assetRoot));
    await materializeFixtureModel("broken-missing-image", modelsDirOf(assetRoot));
    await materializeFixtureModel("broken-clip-cycle", modelsDirOf(assetRoot));
    mkdirSync(join(modelsDirOf(assetRoot), ".hidden"));
    writeFileSync(join(modelsDirOf(assetRoot), "notes.txt"), "");

    const findings = await validateAssets(assetRoot);

    expect([...new Set(findings.map(({ model }) => model))]).toEqual(["broken-clip-cycle", "broken-missing-image"]);
  });
});

describe("既定の背景の検査", () => {
  it("ti-validate-background: JPEG でない・無い・ヘッダーを読む途中で例外になる背景は、落ちずに background-invalid になる", async () => {
    const png = makeAssetRoot();
    const absent = makeAssetRoot();
    const chained = makeAssetRoot();
    addDefaultModel(png);
    addDefaultModel(absent);
    addDefaultModel(chained);
    writeFileSync(join(png, ASSET_PATHS.defaultBackground), pngBytes(4, 2, 8, 6));
    rmSync(join(absent, ASSET_PATHS.defaultBackground));
    writeFileSync(join(chained, ASSET_PATHS.defaultBackground), chainedJpegBytes(200_000));

    const results = await Promise.all([png, absent, chained].map(fileKindsOf));

    expect(results).toEqual(Array.from({ length: 3 }, () => [[ASSET_PATHS.defaultBackground, "background-invalid"]]));
  });
});

describe("モデルのフォルダの口", () => {
  it("ti-validate-port: シンボリックリンクで根の外へ出るモデルのフォルダは path-outside-root", async () => {
    const assetRoot = makeAssetRoot();
    symlinkSync(defaultModelDir, join(modelsDirOf(assetRoot), "linked"));

    expect(await fileKindsOf(assetRoot)).toEqual([[".", "path-outside-root"]]);
  });

  it("ti-validate-port: モデルのフォルダの外を指すシンボリックリンクの画像は file-missing", async () => {
    const assetRoot = makeAssetRoot();
    const folder = addDefaultModel(assetRoot);
    const image = join(folder, MODEL_FILES.partsDir, "nose.png");
    rmSync(image);
    symlinkSync(join(defaultModelDir, MODEL_FILES.partsDir, "nose.png"), image);

    expect(await fileKindsOf(assetRoot)).toEqual([[`${MODEL_FILES.partsDir}nose.png`, "file-missing"]]);
  });

  it("ti-validate-port: 画像と既定の背景の名前でフォルダが在れば、画像は file-missing、背景は background-invalid", async () => {
    const assetRoot = makeAssetRoot();
    const folder = addDefaultModel(assetRoot);
    const image = join(folder, MODEL_FILES.partsDir, "nose.png");
    const background = join(assetRoot, ASSET_PATHS.defaultBackground);
    rmSync(image);
    rmSync(background);
    mkdirSync(image);
    mkdirSync(background);

    expect(await fileKindsOf(assetRoot)).toEqual([
      [`${MODEL_FILES.partsDir}nose.png`, "file-missing"],
      [ASSET_PATHS.defaultBackground, "background-invalid"],
    ]);
  });

  it("ti-validate-port: 画像と既定の背景の名前で名前付きパイプが在っても、読まずに止まらず file-missing と background-invalid の行を書く", () => {
    const assetRoot = makeAssetRoot();
    const folder = addDefaultModel(assetRoot);
    const image = join(folder, MODEL_FILES.partsDir, "nose.png");
    const background = join(assetRoot, ASSET_PATHS.defaultBackground);
    rmSync(image);
    rmSync(background);
    makeNamedPipe(image);
    makeNamedPipe(background);

    const run = runCli([assetRoot], repoRoot, 5_000);
    const fileAndKind = run.stderr.split("\n").map((line) => line.split(" ").slice(1, 3).join(" "));

    expect(run.exitCode).toBe(1);
    expect(fileAndKind).toEqual(
      expect.arrayContaining([`${MODEL_FILES.partsDir}nose.png file-missing`, `${ASSET_PATHS.defaultBackground} background-invalid`]),
    );
  }, 15_000);

  it("ti-validate-port: 上限を超える大きさの定義ファイルは file-too-large", async () => {
    const assetRoot = makeAssetRoot();
    const folder = addDefaultModel(assetRoot);
    writeFileSync(join(folder, MODEL_FILES.meta), "x".repeat(MODEL_LIMITS.metaMaxBytes + 1));

    expect(await fileKindsOf(assetRoot)).toEqual([[MODEL_FILES.meta, "file-too-large"]]);
  });
});

describe("同梱の音声の manifest", () => {
  it("ts-assets-committed: assets/voice/manifest.json は VoiceManifest の形", () => {
    const manifestJson: Json = JSON.parse(readFileSync(join(bundledAssets, ASSET_PATHS.voiceManifest), "utf8"));

    expect(parseVoiceManifest(manifestJson)).not.toBeNull();
  });
});
