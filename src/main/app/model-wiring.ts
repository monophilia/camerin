import { join } from "node:path";
import { MODEL_CATALOG } from "../../contract/types";
import type { Logger, ModelSource } from "../../contract/types";
import { createModelFolderPort, listModelDirs, openModelFolder } from "../adapters/model-files";
import type { IpcDeps } from "../ipc/register";
import { createModelCatalog } from "../services/model-catalog";

export type ModelRoots = { readonly builtin: string; readonly user: string };

type ModelWiringOptions = {
  readonly assetRoot: string;
  readonly userData: string;
  readonly logger: Logger;
  open(path: string): Promise<string>;
};

export const modelRoots = (assetRoot: string, userData: string): ModelRoots => ({
  builtin: join(assetRoot, MODEL_CATALOG.builtinDir),
  user: join(userData, MODEL_CATALOG.userDir),
});

export const createModelWiring = (options: ModelWiringOptions): IpcDeps["models"] => {
  const roots = modelRoots(options.assetRoot, options.userData);
  const rootOf = (source: ModelSource): string => (source === "builtin" ? roots.builtin : roots.user);
  const catalog = createModelCatalog({
    listDirs: (source) => listModelDirs(rootOf(source)),
    folder: (source, name) => createModelFolderPort(rootOf(source), name),
    userDir: roots.user,
    logger: options.logger,
  });
  return {
    list: () => catalog.list(),
    openFolder: () => openModelFolder(roots.user, options.open),
  };
};
