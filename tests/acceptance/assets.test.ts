import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { validateAssets } from "../../scripts/validate-assets";
import { ASSET_PATHS, FIXED_LINES } from "../../src/contract/types";
import type { Json, VoiceManifest, VoiceManifestEntry } from "../../src/contract/types";
import { isText, listOf, shape } from "../../src/shared/guards/primitives";
import { parseVoiceManifest } from "../../src/shared/guards/voice";

const bundledAssetRoot = fileURLToPath(new URL("../../assets", import.meta.url));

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

describe("同梱のリグの受け入れ", () => {
  it("ta-rig-assets: assets/ は ASSET_RULE を満たす（正面 47 + 掴み手 2、横向き 17 パーツ / 14 画像、背景 1 枚）", async () => {
    const violations = await validateAssets(bundledAssetRoot);

    expect(violations).toEqual([]);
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
