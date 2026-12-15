import { statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  ASSET_PATHS,
  FRONT_PART_IDS,
  PEEK_HAND_PARTS,
  RIG_ASSET,
  SIDE_LEFT_ONLY_PART_IDS,
  SIDE_PART_IDS,
  SIDE_TEXTURE_IDS,
} from "../src/contract/types";
import type { AssetViolation, AssetViolationKind, Json, RigManifest, RigPartSpec, SidePartSpec, SideRigManifest } from "../src/contract/types";
import type { Guard } from "../src/shared/guards/primitives";
import { isRigManifest, isSideRigManifest } from "../src/shared/guards/rig";
import { readImageHeader } from "./image-header";
import type { ImageHeader } from "./image-header";

type Loaded<T> = { readonly manifest: T | null; readonly violations: readonly AssetViolation[] };
type MeshSized = { readonly id: string; readonly meshCols: number; readonly meshRows: number };

const RGBA_BIT_DEPTH = 8;

const IMAGE_FILES: readonly string[] = [
  ...[...FRONT_PART_IDS, ...PEEK_HAND_PARTS.map(({ id }) => id)].map((id) => `${ASSET_PATHS.partsDir}${id}.png`),
  ...SIDE_TEXTURE_IDS.map((id) => `${ASSET_PATHS.sidePartsDir}${id}.png`),
];

const violation = (file: string, kind: AssetViolationKind, detail: string): AssetViolation => ({ file, kind, detail });

const fileMissing = (file: string): AssetViolation => violation(file, "file-missing", "file not found");

const overLimit = (file: string, kind: AssetViolationKind, actual: number, limit: number): readonly AssetViolation[] =>
  actual <= limit ? [] : [violation(file, kind, `${actual} > ${limit}`)];

const readIfPresent = async (path: string): Promise<Uint8Array | null> => {
  try {
    return await readFile(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
};

const parseJson = (text: string): Json | undefined => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const loadManifest = async <T>(root: string, file: string, guard: Guard<T>, typeName: string): Promise<Loaded<T>> => {
  const bytes = await readIfPresent(join(root, file));
  if (bytes === null) return { manifest: null, violations: [fileMissing(file)] };
  const parsed = parseJson(new TextDecoder().decode(bytes));
  return guard(parsed)
    ? { manifest: parsed, violations: [] }
    : { manifest: null, violations: [violation(file, "manifest-invalid", `not a ${typeName}`)] };
};

const unique = (values: readonly string[]): readonly string[] => [...new Set(values)];

const duplicated = (values: readonly string[]): readonly string[] => unique(values.filter((value, index) => values.indexOf(value) !== index));

const idViolations = (file: string, actual: readonly string[], expected: readonly string[]): readonly AssetViolation[] => [
  ...expected.filter((id) => !actual.includes(id)).map((id) => violation(file, "part-missing", id)),
  ...unique(actual).filter((id) => !expected.includes(id)).map((id) => violation(file, "part-unexpected", id)),
  ...duplicated(actual).map((id) => violation(file, "part-id-duplicated", id)),
];

const isMeshCount = (value: number): boolean => Number.isInteger(value) && value >= 1 && value <= RIG_ASSET.maxMeshCells;

const meshViolations = (file: string, parts: readonly MeshSized[]): readonly AssetViolation[] =>
  parts
    .filter(({ meshCols, meshRows }) => !isMeshCount(meshCols) || !isMeshCount(meshRows))
    .map(({ id, meshCols, meshRows }) => violation(file, "mesh-out-of-range", `${id} ${meshCols}x${meshRows}`));

const clipViolations = (parts: readonly RigPartSpec[]): readonly AssetViolation[] => {
  const ids = parts.map(({ id }) => id);
  return parts.flatMap(({ id, clipBy }) =>
    clipBy === undefined || ids.includes(clipBy) ? [] : [violation(ASSET_PATHS.rig, "clip-target-missing", `${id} -> ${clipBy}`)],
  );
};

const frontViolations = ({ parts }: RigManifest): readonly AssetViolation[] => [
  ...idViolations(ASSET_PATHS.rig, parts.map(({ id }) => id), FRONT_PART_IDS),
  ...clipViolations(parts),
  ...meshViolations(ASSET_PATHS.rig, parts),
];

const textureViolations = (parts: readonly SidePartSpec[]): readonly AssetViolation[] => {
  const actual = unique(parts.map(({ textureId }) => textureId));
  const expected: readonly string[] = SIDE_TEXTURE_IDS;
  return [
    ...expected.filter((id) => !actual.includes(id)).map((id) => violation(ASSET_PATHS.sideRig, "side-texture-missing", id)),
    ...actual.filter((id) => !expected.includes(id)).map((id) => violation(ASSET_PATHS.sideRig, "manifest-invalid", `textureId ${id}`)),
  ];
};

const leftOnlyViolations = (parts: readonly SidePartSpec[]): readonly AssetViolation[] => {
  const actual = parts.filter(({ leftOnly }) => leftOnly === true).map(({ id }) => id);
  const expected: readonly string[] = SIDE_LEFT_ONLY_PART_IDS;
  return [...actual.filter((id) => !expected.includes(id)), ...expected.filter((id) => !actual.includes(id))].map((id) =>
    violation(ASSET_PATHS.sideRig, "manifest-invalid", `leftOnly ${id}`),
  );
};

const sideViolations = ({ parts }: SideRigManifest): readonly AssetViolation[] => [
  ...idViolations(ASSET_PATHS.sideRig, parts.map(({ id }) => id), SIDE_PART_IDS),
  ...textureViolations(parts),
  ...leftOnlyViolations(parts),
  ...meshViolations(ASSET_PATHS.sideRig, parts),
];

const describeHeader = (header: ImageHeader | null): string => {
  if (header === null) return "unreadable header";
  return header.kind === "png"
    ? `png ${header.width}x${header.height} bitDepth ${header.bitDepth} colorType ${header.colorType}`
    : `jpeg ${header.width}x${header.height}`;
};

const formatViolations = (file: string, header: ImageHeader | null): readonly AssetViolation[] =>
  header?.kind === "png" && header.bitDepth === RGBA_BIT_DEPTH && header.colorType === RIG_ASSET.pngColorType
    ? []
    : [violation(file, "image-not-png-rgba", describeHeader(header))];

const sizeViolations = (file: string, header: ImageHeader | null): readonly AssetViolation[] =>
  header?.kind === "png" && Math.max(header.width, header.height) > RIG_ASSET.maxTextureSizePx
    ? [violation(file, "image-too-large", `${header.width}x${header.height} > ${RIG_ASSET.maxTextureSizePx}`)]
    : [];

const imageViolations = async (root: string, file: string): Promise<readonly AssetViolation[]> => {
  const bytes = await readIfPresent(join(root, file));
  if (bytes === null) return [fileMissing(file)];
  const header = readImageHeader(bytes);
  return [
    ...overLimit(file, "file-too-large", bytes.byteLength, RIG_ASSET.maxPartFileBytes),
    ...formatViolations(file, header),
    ...sizeViolations(file, header),
  ];
};

const backgroundViolations = async (root: string): Promise<readonly AssetViolation[]> => {
  const file = ASSET_PATHS.roomBackground;
  const bytes = await readIfPresent(join(root, file));
  if (bytes === null) return [fileMissing(file)];
  const header = readImageHeader(bytes);
  const { maxBytes, maxWidthPx, maxHeightPx } = RIG_ASSET.background;
  return header?.kind === "jpeg" && bytes.byteLength <= maxBytes && header.width <= maxWidthPx && header.height <= maxHeightPx
    ? []
    : [violation(file, "background-invalid", `${describeHeader(header)} ${bytes.byteLength} bytes`)];
};

export const validateAssets = async (assetRoot: string): Promise<readonly AssetViolation[]> => {
  const [front, side, images, background] = await Promise.all([
    loadManifest(assetRoot, ASSET_PATHS.rig, isRigManifest, "RigManifest"),
    loadManifest(assetRoot, ASSET_PATHS.sideRig, isSideRigManifest, "SideRigManifest"),
    Promise.all(IMAGE_FILES.map((file) => imageViolations(assetRoot, file))),
    backgroundViolations(assetRoot),
  ]);
  return [
    ...front.violations,
    ...(front.manifest === null ? [] : frontViolations(front.manifest)),
    ...side.violations,
    ...(side.manifest === null ? [] : sideViolations(side.manifest)),
    ...images.flat(),
    ...background,
  ];
};

const isDirectory = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

const main = async (): Promise<void> => {
  const { positionals } = parseArgs({ args: process.argv.slice(2), allowPositionals: true });
  const [assetRoot] = positionals;
  if (assetRoot === undefined || !isDirectory(assetRoot)) {
    console.error("usage: bun scripts/validate-assets.ts <assetRoot>");
    process.exit(2);
  }
  const violations = await validateAssets(assetRoot);
  for (const { file, kind, detail } of violations) console.error(`${file} ${kind} ${detail}`);
  process.exit(violations.length === 0 ? 0 : 1);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
