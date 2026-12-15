import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ASSET_PATHS } from "../../src/contract/types";
import type { RigManifest, SideRigManifest } from "../../src/contract/types";
import { isRigManifest, isSideRigManifest } from "../../src/shared/guards/rig";

const bundledAssetRoot = fileURLToPath(new URL("../../assets", import.meta.url));

const readJson = (path: string) => JSON.parse(readFileSync(join(bundledAssetRoot, path), "utf8"));

export const loadFrontRig = (): RigManifest => {
  const value = readJson(ASSET_PATHS.rig);
  if (!isRigManifest(value)) throw new Error(`${ASSET_PATHS.rig} が RigManifest の形でない`);
  return value;
};

export const loadSideRig = (): SideRigManifest => {
  const value = readJson(ASSET_PATHS.sideRig);
  if (!isSideRigManifest(value)) throw new Error(`${ASSET_PATHS.sideRig} が SideRigManifest の形でない`);
  return value;
};
