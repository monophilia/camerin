import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { validateAssets } from "../../scripts/validate-assets";
import { ASSET_PATHS, FIXED_LINES } from "../../src/contract/types";
import type { Json, VoiceManifest, VoiceManifestEntry } from "../../src/contract/types";
import { isText, listOf, shape } from "../../src/shared/guards/primitives";
import { parseVoiceManifest } from "../../src/shared/guards/voice";

const bundledAssetRoot = fileURLToPath(new URL("../../assets", import.meta.url));
const rigGoldenDir = fileURLToPath(new URL("../fixtures/rig-golden", import.meta.url));

type VoiceInspection = {
  readonly shapeValid: boolean;
  readonly missingFiles: readonly string[];
  readonly unknownLines: readonly string[];
};

type ListedLineIds = { readonly entries: readonly { readonly lineId: string }[] };

const isListedLineIds = shape<ListedLineIds>({ entries: listOf(shape<{ readonly lineId: string }>({ lineId: isText })) });

const fixedLineIds: readonly string[] = Object.keys(FIXED_LINES);

const isFileUnderVoiceDir = (assetRoot: string, file: string): boolean => {
  const path = relative(resolve(assetRoot, ASSET_PATHS.voiceDir), resolve(assetRoot, file));
  const isInside = path !== "" && path.split(sep)[0] !== ".." && !isAbsolute(path);
  return isInside && statSync(resolve(assetRoot, file), { throwIfNoEntry: false })?.isFile() === true;
};

const inspectVoiceAssets = (assetRoot: string): VoiceInspection => {
  const parsed: Json = JSON.parse(readFileSync(join(assetRoot, ASSET_PATHS.voiceManifest), "utf8"));
  const manifest = parseVoiceManifest(parsed);
  return manifest !== null && isListedLineIds(parsed)
    ? {
        shapeValid: true,
        missingFiles: manifest.entries.map(({ file }) => file).filter((file) => !isFileUnderVoiceDir(assetRoot, file)),
        unknownLines: parsed.entries.map(({ lineId }) => lineId).filter((lineId) => !fixedLineIds.includes(lineId)),
      }
    : { shapeValid: false, missingFiles: [], unknownLines: [] };
};

const tempRoots: string[] = [];

const makeAssetRoot = (manifest: Json, files: readonly string[]): string => {
  const assetRoot = mkdtempSync(join(tmpdir(), "voice-assets-"));
  tempRoots.push(assetRoot);
  mkdirSync(join(assetRoot, dirname(ASSET_PATHS.voiceManifest)), { recursive: true });
  writeFileSync(join(assetRoot, ASSET_PATHS.voiceManifest), JSON.stringify(manifest));
  for (const file of files) {
    mkdirSync(dirname(join(assetRoot, file)), { recursive: true });
    writeFileSync(join(assetRoot, file), "");
  }
  return assetRoot;
};

const entry = (file: string): VoiceManifestEntry => ({
  lineId: "greet-morning",
  textSha256: "ab".repeat(32),
  speakerStyleId: 1,
  file,
});

const manifestOf = (entries: readonly VoiceManifestEntry[]): VoiceManifest => ({ version: 1, engine: "aivis", entries });

afterAll(() => {
  for (const directory of tempRoots) rmSync(directory, { recursive: true, force: true });
});

describe("同梱のモデルと背景の受け入れ", () => {
  it("ta-assets-models: assets/ は VALIDATE_ASSETS_RULE の違反が 0 件で、assets/rig が無く、既定の背景が在り、基準値が assets の下に無い", async () => {
    const violations = await validateAssets(bundledAssetRoot);
    const goldenNames = readdirSync(rigGoldenDir);
    const assetNames = readdirSync(bundledAssetRoot, { encoding: "utf8", recursive: true }).map((path) => basename(path));

    expect([violations, existsSync(join(bundledAssetRoot, "rig"))]).toEqual([[], false]);
    expect(existsSync(join(bundledAssetRoot, ASSET_PATHS.defaultBackground))).toBe(true);
    expect([goldenNames.length > 0, goldenNames.filter((name) => assetNames.includes(name))]).toEqual([true, []]);
  });
});

describe("同梱の音声の受け入れ", () => {
  it("ta-voice-manifest: assets/voice/manifest.json は VoiceManifest の形で、エントリのファイルが voice/ の下に在り、台帳に無い lineId を持たない", () => {
    const { shapeValid, missingFiles, unknownLines } = inspectVoiceAssets(bundledAssetRoot);

    expect(shapeValid).toBe(true);
    expect({ missingFiles, unknownLines }).toEqual({ missingFiles: [], unknownLines: [] });
  });

  it("ta-voice-manifest: 形の誤った manifest は shapeValid が false になり、台帳に無い lineId のエントリは形の誤りにならず unknownLines に入る", () => {
    const wrongEngine = makeAssetRoot({ version: 1, engine: "unknown-engine", entries: [] }, []);
    const unknownLine = makeAssetRoot({ ...manifestOf([]), entries: [{ ...entry("voice/greet-morning.wav"), lineId: "unknown-line" }] }, [
      "voice/greet-morning.wav",
    ]);

    expect([inspectVoiceAssets(wrongEngine).shapeValid, inspectVoiceAssets(unknownLine).shapeValid]).toEqual([false, true]);
    expect(inspectVoiceAssets(unknownLine).unknownLines).toEqual(["unknown-line"]);
  });

  it("ta-voice-manifest: 存在しないファイルを指すエントリと voice/ の外を指すエントリは missingFiles に入り、voice/ の下に在るファイルは入らない", () => {
    const assetRoot = makeAssetRoot(
      manifestOf([entry("voice/greet-morning.wav"), entry("voice/absent.wav"), entry("models/outside.wav"), entry("../escape.wav")]),
      ["voice/greet-morning.wav", "models/outside.wav"],
    );

    expect(inspectVoiceAssets(assetRoot)).toEqual({
      shapeValid: true,
      missingFiles: ["voice/absent.wav", "models/outside.wav", "../escape.wav"],
      unknownLines: [],
    });
  });
});
