import { readdir, readFile, realpath, stat } from "node:fs/promises";
import type { Stats } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ASSET_PATHS, MODEL_CATALOG, MODEL_FILES, RIG_ASSET } from "../src/contract/types";
import type { ModelViolation } from "../src/contract/types";
import { readImageHeader } from "../src/shared/image-header";
import type { ImageHeader } from "../src/shared/image-header";
import { checkModelFolder } from "../src/shared/model/check";
import type { ModelFileRead, ModelFolderPort } from "../src/shared/model/check";

type Finding = { readonly model: string; readonly violation: ModelViolation };

const MISSING: ModelFileRead = { kind: "missing" };

const attempt = async <T>(run: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await run();
  } catch {
    return fallback;
  }
};

const isDirectory = async (path: string): Promise<boolean> => (await attempt<Stats | null>(() => stat(path), null))?.isDirectory() === true;

const readLimited = async (path: string, maxBytes: number): Promise<ModelFileRead> => {
  const { size } = await stat(path);
  return size > maxBytes ? { kind: "too-large", size } : { kind: "ok", bytes: await readFile(path) };
};

const readConfined = async (modelsRoot: string, name: string, relativePath: string, maxBytes: number): Promise<ModelFileRead> => {
  const folder = join(await realpath(modelsRoot), name);
  const path = await realpath(join(modelsRoot, name, relativePath));
  return path.startsWith(folder + sep) ? readLimited(path, maxBytes) : MISSING;
};

const folderPort = (modelsRoot: string, name: string): ModelFolderPort => ({
  insideRoot: () =>
    attempt(async () => (await realpath(join(modelsRoot, name))) === join(await realpath(modelsRoot), name), false),
  read: (relativePath, maxBytes) => attempt(() => readConfined(modelsRoot, name, relativePath, maxBytes), MISSING),
});

const checkModel = async (modelsRoot: string, name: string): Promise<readonly Finding[]> => {
  const { violations } = await checkModelFolder(name, folderPort(modelsRoot, name));
  return violations.map((violation) => ({ model: name, violation }));
};

const headerOf = (bytes: Uint8Array): ImageHeader | null => {
  try {
    return readImageHeader(bytes);
  } catch {
    return null;
  }
};

const backgroundInvalid = (detail: string): readonly ModelViolation[] => [
  { file: ASSET_PATHS.defaultBackground, kind: "background-invalid", detail },
];

const checkDefaultBackground = async (assetRoot: string): Promise<readonly ModelViolation[]> => {
  const limits = RIG_ASSET.background;
  const read = await attempt(() => readLimited(join(assetRoot, ASSET_PATHS.defaultBackground), limits.maxBytes), MISSING);
  if (read.kind === "missing") return backgroundInvalid("ファイルが無い");
  if (read.kind === "too-large") return backgroundInvalid(`${read.size} バイトは上限 ${limits.maxBytes} バイトを超える`);
  const header = headerOf(read.bytes);
  if (header?.kind !== "jpeg") return backgroundInvalid("JPEG でない");
  return header.width > limits.maxWidthPx || header.height > limits.maxHeightPx
    ? backgroundInvalid(`${header.width}×${header.height} は上限 ${limits.maxWidthPx}×${limits.maxHeightPx} を超える`)
    : [];
};

const listModels = async (modelsRoot: string): Promise<readonly string[]> => {
  const names = await attempt(() => readdir(modelsRoot), []);
  const folders = await Promise.all(names.map(async (name) => !name.startsWith(".") && (await isDirectory(join(modelsRoot, name)))));
  return names.filter((_, index) => folders[index] === true).sort();
};

const checkAssetRoot = async (assetRoot: string): Promise<readonly Finding[]> => {
  const rootName = basename(assetRoot);
  const modelsRoot = join(assetRoot, MODEL_CATALOG.builtinDir);
  const names = await listModels(modelsRoot);
  const [models, background] = await Promise.all([
    Promise.all(names.map((name) => checkModel(modelsRoot, name))),
    checkDefaultBackground(assetRoot),
  ]);
  const noModels: readonly Finding[] =
    names.length === 0
      ? [{ model: rootName, violation: { file: MODEL_CATALOG.builtinDir, kind: "file-missing", detail: "モデルのフォルダが 1 つも無い" } }]
      : [];
  return [...noModels, ...models.flat(), ...background.map((violation) => ({ model: rootName, violation }))];
};

export const validateAssets = async (target: string): Promise<readonly Finding[]> => {
  const folder = resolve(target);
  const isModelFolder = (await attempt<Stats | null>(() => stat(join(folder, MODEL_FILES.meta)), null)) !== null;
  return isModelFolder ? checkModel(dirname(folder), basename(folder)) : checkAssetRoot(folder);
};

const main = async (): Promise<void> => {
  const [target] = process.argv.slice(2);
  if (target === undefined || !(await isDirectory(target))) {
    console.error("usage: bun scripts/validate-assets.ts <assetRoot | modelFolder>");
    process.exit(2);
  }
  const findings = await validateAssets(target);
  for (const { model, violation: { file, kind, detail } } of findings) console.error(`${model} ${file} ${kind} ${detail}`);
  process.exit(findings.length === 0 ? 0 : 1);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
