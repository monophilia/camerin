import { FIELD_CHAR_LIMITS, MODEL_CATALOG, MODEL_FILES } from "../../contract/types";
import type { Logger, ModelCatalog, ModelEntry, ModelRef, ModelSource } from "../../contract/types";
import { fallbackEntry, modelRootUrl } from "../../shared/model/active";
import { checkModelFolder } from "../../shared/model/check";
import type { ModelFolderPort } from "../../shared/model/check";

export interface ModelCatalogPorts {
  listDirs(source: ModelSource): Promise<readonly string[]>;
  folder(source: ModelSource, name: string): ModelFolderPort;
  userDir: string;
  logger: Logger;
}

export interface ModelCatalogService {
  list(): Promise<ModelCatalog>;
}

const DEFAULT_BACKGROUND_URL = fallbackEntry().backgroundUrl;

const refsOf = (source: ModelSource, ids: readonly string[]): readonly ModelRef[] => ids.map((id) => ({ source, id }));

const entryOf = async (ref: ModelRef, port: ModelFolderPort, logger: Logger): Promise<ModelEntry> => {
  const { violations, meta, hasBackground } = await checkModelFolder(ref.id, port);
  const problem = violations.at(0)?.kind ?? null;
  const rootUrl = modelRootUrl(ref);
  if (problem !== null) logger.info("model.invalid", { source: ref.source, id: ref.id, kind: problem });
  return {
    ref,
    displayName: meta?.displayName ?? ref.id.slice(0, FIELD_CHAR_LIMITS.displayName),
    state: problem === null ? "ready" : "invalid",
    problem,
    rootUrl,
    backgroundUrl: problem === null && hasBackground ? `${rootUrl}${MODEL_FILES.background}` : DEFAULT_BACKGROUND_URL,
  };
};

export const createModelCatalog = (ports: ModelCatalogPorts): ModelCatalogService => {
  const sortedDirs = async (source: ModelSource): Promise<readonly string[]> => [...(await ports.listDirs(source))].sort();

  const list = async (): Promise<ModelCatalog> => {
    const [builtin, user] = await Promise.all([sortedDirs("builtin"), sortedDirs("user")]);
    for (const id of user.slice(MODEL_CATALOG.maxUserModels)) ports.logger.info("model.skipped", { source: "user", id });
    const targets = [...refsOf("builtin", builtin), ...refsOf("user", user.slice(0, MODEL_CATALOG.maxUserModels))];
    const entries: ModelEntry[] = [];
    for (const ref of targets) entries.push(await entryOf(ref, ports.folder(ref.source, ref.id), ports.logger));
    return { entries, userDir: ports.userDir };
  };

  return { list };
};
