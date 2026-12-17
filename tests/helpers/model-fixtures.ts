import { copyFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURE_MODELS = ["mini-costume", "broken-clip-cycle", "broken-missing-image"] as const;

export type FixtureModelName = (typeof FIXTURE_MODELS)[number];

type ImagesJson = { readonly parts: readonly string[]; readonly side_parts: readonly string[] };

const fixtureRoot = fileURLToPath(new URL("../fixtures/models", import.meta.url));
const defaultModelRoot = fileURLToPath(new URL("../../assets/models/violet-gothic", import.meta.url));
const DEFINITION_FILES = ["model.json", "rig.json", "side_rig.json", "images.json"] as const;

const copyImages = async (folder: "parts" | "side_parts", names: readonly string[], destDir: string): Promise<void> => {
  await mkdir(join(destDir, folder), { recursive: true });
  await Promise.all(names.map((name) => copyFile(join(defaultModelRoot, folder, name), join(destDir, folder, name))));
};

export const materializeFixtureModel = async (name: FixtureModelName, destParent: string): Promise<string> => {
  const sourceDir = join(fixtureRoot, name);
  const destDir = join(destParent, name);
  await mkdir(destDir, { recursive: true });
  await Promise.all(DEFINITION_FILES.map((file) => copyFile(join(sourceDir, file), join(destDir, file))));
  const images: ImagesJson = JSON.parse(await readFile(join(sourceDir, "images.json"), "utf8"));
  await copyImages("parts", images.parts, destDir);
  await copyImages("side_parts", images.side_parts, destDir);
  return destDir;
};
