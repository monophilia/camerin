import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { ASSET_PATHS } from "../../src/contract/types";
import type { Json, VoiceManifest, VoiceManifestEntry } from "../../src/contract/types";
import { parseVoiceManifest } from "../../src/shared/guards/voice";

const bundledAssetRoot = fileURLToPath(new URL("../../assets", import.meta.url));

type VoiceInspection = { readonly shapeValid: boolean; readonly missingFiles: readonly string[] };

const isFileUnderVoiceDir = (assetRoot: string, file: string): boolean => {
  const path = relative(resolve(assetRoot, ASSET_PATHS.voiceDir), resolve(assetRoot, file));
  const isInside = path !== "" && path.split(sep)[0] !== ".." && !isAbsolute(path);
  return isInside && statSync(resolve(assetRoot, file), { throwIfNoEntry: false })?.isFile() === true;
};

const inspectVoiceAssets = (assetRoot: string): VoiceInspection => {
  const parsed: Json = JSON.parse(readFileSync(join(assetRoot, ASSET_PATHS.voiceManifest), "utf8"));
  const manifest = parseVoiceManifest(parsed);
  return manifest !== null
    ? { shapeValid: true, missingFiles: manifest.entries.map(({ file }) => file).filter((file) => !isFileUnderVoiceDir(assetRoot, file)) }
    : { shapeValid: false, missingFiles: [] };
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

describe("同梱の音声の受け入れ", () => {
  it("ta-prebuild-voice-manifest: assets/voice/manifest.json は VoiceManifest の形で、エントリのファイルが voice/ の下に在る", () => {
    const { shapeValid, missingFiles } = inspectVoiceAssets(bundledAssetRoot);

    expect(shapeValid).toBe(true);
    expect(missingFiles).toEqual([]);
  });

  it("ta-prebuild-voice-manifest: 形の誤った manifest は shapeValid が false になり、台帳に無い lineId のエントリは捨てられて形の誤りにならない", () => {
    const wrongEngine = makeAssetRoot({ version: 1, engine: "unknown-engine", entries: [] }, []);
    const unknownLine = makeAssetRoot({ ...manifestOf([]), entries: [{ ...entry("voice/greet-morning.wav"), lineId: "unknown-line" }] }, [
      "voice/greet-morning.wav",
    ]);

    expect([inspectVoiceAssets(wrongEngine).shapeValid, inspectVoiceAssets(unknownLine).shapeValid]).toEqual([false, true]);
  });

  it("ta-prebuild-voice-manifest: 存在しないファイルを指すエントリと voice/ の外を指すエントリは missingFiles に入り、voice/ の下に在るファイルは入らない", () => {
    const assetRoot = makeAssetRoot(
      manifestOf([entry("voice/greet-morning.wav"), entry("voice/absent.wav"), entry("models/outside.wav"), entry("../escape.wav")]),
      ["voice/greet-morning.wav", "models/outside.wav"],
    );

    expect(inspectVoiceAssets(assetRoot)).toEqual({
      shapeValid: true,
      missingFiles: ["voice/absent.wav", "models/outside.wav", "../escape.wav"],
    });
  });
});
