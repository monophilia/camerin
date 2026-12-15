import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_MODEL, MODEL_CATALOG, MODEL_FILES } from "../../src/contract/types";
import type { FrontRigJson, ModelMetaJson, RigModel, SideRigJson } from "../../src/contract/types";
import { isFrontRigJson, isModelMetaJson, isSideRigJson } from "../../src/shared/guards/rig";
import { checkManifests } from "../../src/shared/model/check";
import { resolveModel } from "../../src/shared/model/resolve";

const bundledAssetRoot = fileURLToPath(new URL("../../assets", import.meta.url));

export type ModelJson = {
  readonly meta: ModelMetaJson;
  readonly front: FrontRigJson;
  readonly side: SideRigJson;
};

const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

export const loadModelJsonFromDir = (dir: string): ModelJson => {
  const meta = readJson(join(dir, MODEL_FILES.meta));
  const front = readJson(join(dir, MODEL_FILES.front));
  const side = readJson(join(dir, MODEL_FILES.side));
  if (!isModelMetaJson(meta)) throw new Error(`${MODEL_FILES.meta} が ModelMetaJson の形でない: ${dir}`);
  if (!isFrontRigJson(front)) throw new Error(`${MODEL_FILES.front} が FrontRigJson の形でない: ${dir}`);
  if (!isSideRigJson(side)) throw new Error(`${MODEL_FILES.side} が SideRigJson の形でない: ${dir}`);
  return { meta, front, side };
};

export const resolveModelJson = ({ meta, front, side }: ModelJson): RigModel => {
  const violations = checkManifests(meta, front, side);
  if (violations.length > 0) {
    const summary = violations.map(({ file, kind, detail }) => `${file} ${kind} ${detail}`).join(" / ");
    throw new Error(`MODEL_CHECK_RULE の検査に通らない: ${summary}`);
  }
  return resolveModel(meta, front, side);
};

export const loadModelFromDir = (dir: string): RigModel => resolveModelJson(loadModelJsonFromDir(dir));

export const defaultModelDir = (): string => join(bundledAssetRoot, MODEL_CATALOG.builtinDir, DEFAULT_MODEL.id);

export const loadDefaultModelJson = (): ModelJson => loadModelJsonFromDir(defaultModelDir());

export const loadDefaultModel = (): RigModel => loadModelFromDir(defaultModelDir());
