import { MODEL_FILES } from "../../contract/types";
import type { Json, Result, RigModel } from "../../contract/types";
import { isFrontRigJson, isModelMetaJson, isSideRigJson } from "../../shared/guards/rig";
import { checkManifests } from "../../shared/model/check";
import { resolveModel } from "../../shared/model/resolve";

export type RigAssets = {
  readonly model: RigModel;
  readonly frontImages: ReadonlyMap<string, TexImageSource>;
  readonly sideImages: ReadonlyMap<string, TexImageSource>;
};

export type AssetPorts = {
  loadJson(url: string): Promise<Json>;
  loadImage(url: string): Promise<TexImageSource | null>;
};

type Images = ReadonlyMap<string, TexImageSource>;

const FAILED = { ok: false, code: "asset-load-failed" } as const;

const settle = <T>(read: () => Promise<T>): Promise<T | null> => Promise.resolve().then(read).catch(() => null);

const loadImages = async (ports: AssetPorts, directoryUrl: string, names: readonly string[]): Promise<Images | null> => {
  const loaded = await Promise.all(
    [...new Set(names)].map(async (name) => [name, await settle(() => ports.loadImage(`${directoryUrl}${name}`))] as const),
  );
  const images = new Map<string, TexImageSource>();
  for (const [name, image] of loaded) {
    if (image === null) return null;
    images.set(name, image);
  }
  return images;
};

export const loadRigModel = async (ports: AssetPorts, rootUrl: string): Promise<Result<RigAssets, "asset-load-failed">> => {
  const [meta, front, side] = await Promise.all(
    [MODEL_FILES.meta, MODEL_FILES.front, MODEL_FILES.side].map((file) => settle(() => ports.loadJson(`${rootUrl}${file}`))),
  );
  if (!isModelMetaJson(meta) || !isFrontRigJson(front) || !isSideRigJson(side)) return FAILED;
  if (checkManifests(meta, front, side).length > 0) return FAILED;
  const model = resolveModel(meta, front, side);
  const [frontImages, sideImages] = await Promise.all([
    loadImages(ports, `${rootUrl}${MODEL_FILES.partsDir}`, model.front.parts.map(({ image }) => image)),
    loadImages(ports, `${rootUrl}${MODEL_FILES.sidePartsDir}`, model.side.parts.map(({ image }) => image)),
  ]);
  if (frontImages === null || sideImages === null) return FAILED;
  return { ok: true, value: { model, frontImages, sideImages } };
};
