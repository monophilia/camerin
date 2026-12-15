import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { ASSET_PATHS } from "../../contract/types";
import type { Json, VoiceFiles, VoiceManifest } from "../../contract/types";
import { isVoiceManifest } from "../../shared/guards/layout";

const EMPTY_MANIFEST: VoiceManifest = { version: 1, engine: "aivis", entries: [] };

const readManifest = async (file: string): Promise<VoiceManifest> => {
  try {
    const parsed: Json = JSON.parse(await readFile(file, "utf8"));
    return isVoiceManifest(parsed) ? parsed : EMPTY_MANIFEST;
  } catch {
    return EMPTY_MANIFEST;
  }
};

const readBytes = async (file: string): Promise<Uint8Array | null> => {
  try {
    return new Uint8Array(await readFile(file));
  } catch {
    return null;
  }
};

const isInside = (dir: string, target: string): boolean => {
  const path = relative(dir, target);
  return path !== "" && path.split(sep)[0] !== ".." && !isAbsolute(path);
};

export const createVoiceFiles = (assetRoot: string, cacheDir: string): VoiceFiles => {
  const voiceDir = resolve(assetRoot, ASSET_PATHS.voiceDir);
  const cacheFile = (key: string): string => join(cacheDir, `${createHash("sha256").update(key).digest("hex")}.wav`);
  return {
    manifest: () => readManifest(join(assetRoot, ASSET_PATHS.voiceManifest)),
    readPrebuilt: async (file) => {
      const target = resolve(assetRoot, file);
      return isInside(voiceDir, target) ? readBytes(target) : null;
    },
    readCache: (key) => readBytes(cacheFile(key)),
    writeCache: async (key, wav) => {
      const file = cacheFile(key);
      const temp = `${file}.${randomUUID()}.tmp`;
      try {
        await mkdir(cacheDir, { recursive: true });
        await writeFile(temp, wav);
        await rename(temp, file);
      } catch {
        await rm(temp, { force: true }).catch(() => undefined);
      }
    },
  };
};
