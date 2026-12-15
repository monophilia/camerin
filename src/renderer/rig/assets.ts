import { ASSET_PATHS, FRONT_PART_IDS, PEEK_HAND_PARTS, SIDE_PART_IDS } from "../../contract/types";
import type { Json, Result, RigManifest, SideRigManifest } from "../../contract/types";
import { isRigManifest, isSideRigManifest } from "../../shared/guards/rig";

export type RigAssets = {
  readonly front: RigManifest;
  readonly side: SideRigManifest;
  readonly partImages: ReadonlyMap<string, TexImageSource>;
  readonly textureImages: ReadonlyMap<string, TexImageSource>;
};

export type AssetPorts = {
  loadJson(path: string): Promise<Json>;
  loadImage(path: string): Promise<TexImageSource | null>;
};

type Images = ReadonlyMap<string, TexImageSource>;

const FAILED = { ok: false, code: "asset-load-failed" } as const;

const settle = <T>(pending: Promise<T>): Promise<T | null> => pending.catch(() => null);

const containsAll = (present: readonly string[], required: readonly string[]): boolean => {
  const presentIds = new Set(present);
  return required.every((id) => presentIds.has(id));
};

const loadImages = async (ports: AssetPorts, directory: string, keys: readonly string[]): Promise<Images | null> => {
  const loaded = await Promise.all(
    [...new Set(keys)].map(async (key) => [key, await settle(ports.loadImage(`${directory}${key}.png`))] as const),
  );
  const images = new Map<string, TexImageSource>();
  for (const [key, image] of loaded) {
    if (image === null) return null;
    images.set(key, image);
  }
  return images;
};

export const loadRigAssets = async (ports: AssetPorts): Promise<Result<RigAssets, "asset-load-failed">> => {
  const [front, side] = await Promise.all([
    settle(ports.loadJson(ASSET_PATHS.rig)),
    settle(ports.loadJson(ASSET_PATHS.sideRig)),
  ]);
  if (!isRigManifest(front) || !isSideRigManifest(side)) return FAILED;
  if (!containsAll(front.parts.map(({ id }) => id), FRONT_PART_IDS)) return FAILED;
  if (!containsAll(side.parts.map(({ id }) => id), SIDE_PART_IDS)) return FAILED;
  const [partImages, textureImages] = await Promise.all([
    loadImages(
      ports,
      ASSET_PATHS.partsDir,
      [...front.parts, ...PEEK_HAND_PARTS].map(({ id }) => id),
    ),
    loadImages(
      ports,
      ASSET_PATHS.sidePartsDir,
      side.parts.map(({ textureId }) => textureId),
    ),
  ]);
  if (partImages === null || textureImages === null) return FAILED;
  return { ok: true, value: { front, side, partImages, textureImages } };
};
