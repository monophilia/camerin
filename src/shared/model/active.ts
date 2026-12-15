import { APP_PROTOCOL, ASSET_PATHS, DEFAULT_MODEL } from "../../contract/types";
import type { ActiveModel, ModelCatalog, ModelEntry, ModelRef } from "../../contract/types";

export const sameModel = (a: ModelRef, b: ModelRef): boolean => a.source === b.source && a.id === b.id;

export const modelRootUrl = (ref: ModelRef): string =>
  `${APP_PROTOCOL.scheme}://${APP_PROTOCOL.host}${APP_PROTOCOL.modelsPrefix}${ref.source}/${encodeURIComponent(ref.id)}/`;

const defaultBackgroundUrl = (): string =>
  `${APP_PROTOCOL.scheme}://${APP_PROTOCOL.host}${APP_PROTOCOL.assetsPrefix}${ASSET_PATHS.defaultBackground}`;

export const fallbackEntry = (): ModelEntry => ({
  ref: DEFAULT_MODEL,
  displayName: DEFAULT_MODEL.id,
  state: "ready",
  problem: null,
  rootUrl: modelRootUrl(DEFAULT_MODEL),
  backgroundUrl: defaultBackgroundUrl(),
});

export const resolveActiveModel = (catalog: ModelCatalog | null, requested: ModelRef): ActiveModel => {
  if (catalog === null) {
    return { entry: fallbackEntry(), requested, problem: sameModel(requested, DEFAULT_MODEL) ? null : "model-not-found" };
  }
  const chosen = catalog.entries.find((entry) => sameModel(entry.ref, requested));
  if (chosen?.state === "ready") {
    return { entry: chosen, requested, problem: null };
  }
  const entry = catalog.entries.find((candidate) => sameModel(candidate.ref, DEFAULT_MODEL)) ?? fallbackEntry();
  return { entry, requested, problem: chosen?.problem ?? "model-not-found" };
};
