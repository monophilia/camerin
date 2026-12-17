import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL } from "../../../src/contract/types";
import type { ModelCatalog, ModelEntry, ModelRef } from "../../../src/contract/types";
import { resolveActiveModel } from "../../../src/shared/model/active";

const defaultBackgroundUrl = "app://room/assets/background/room_bg.jpg";

const miniRef: ModelRef = { source: "user", id: "mini-costume" };
const brokenRef: ModelRef = { source: "user", id: "broken-costume" };
const absentRef: ModelRef = { source: "user", id: "absent-costume" };

const defaultEntry: ModelEntry = {
  ref: DEFAULT_MODEL,
  displayName: "Violet Gothic",
  state: "ready",
  problem: null,
  rootUrl: "app://room/models/builtin/violet-gothic/",
  backgroundUrl: defaultBackgroundUrl,
};

const miniEntry: ModelEntry = {
  ref: miniRef,
  displayName: "Mini Costume",
  state: "ready",
  problem: null,
  rootUrl: "app://room/models/user/mini-costume/",
  backgroundUrl: "app://room/models/user/mini-costume/room_bg.jpg",
};

const brokenEntry: ModelEntry = {
  ref: brokenRef,
  displayName: "Broken Costume",
  state: "invalid",
  problem: "clip-chain",
  rootUrl: "app://room/models/user/broken-costume/",
  backgroundUrl: defaultBackgroundUrl,
};

const catalog: ModelCatalog = { entries: [defaultEntry, miniEntry, brokenEntry], userDir: "/data/models" };

const catalogWithoutDefault: ModelCatalog = { entries: [miniEntry], userDir: "/data/models" };

describe("resolveActiveModel", () => {
  it("一覧に選んだモデルが ready であれば、そのモデルで problem は null", () => {
    expect(resolveActiveModel(catalog, miniRef)).toEqual({ entry: miniEntry, requested: miniRef, problem: null });
  });

  it("選んだモデルが invalid・一覧に無い・一覧を取れない時は、DEFAULT_MODEL のモデルで描く", () => {
    const invalid = resolveActiveModel(catalog, brokenRef);
    const missing = resolveActiveModel(catalog, absentRef);
    const none = resolveActiveModel(null, miniRef);

    expect([invalid.problem, missing.problem, none.entry.rootUrl]).toEqual(["clip-chain", "model-not-found", "app://room/models/builtin/violet-gothic/"]);

    expect([invalid.entry, missing.entry]).toEqual([defaultEntry, defaultEntry]);
    expect([invalid.requested, missing.requested, none.requested]).toEqual([brokenRef, absentRef, miniRef]);

    expect(none.entry).toEqual({
      ref: DEFAULT_MODEL,
      displayName: DEFAULT_MODEL.id,
      state: "ready",
      problem: null,
      rootUrl: "app://room/models/builtin/violet-gothic/",
      backgroundUrl: defaultBackgroundUrl,
    });
    expect(none.problem).toBe("model-not-found");
    expect(resolveActiveModel(null, DEFAULT_MODEL).problem).toBeNull();
    expect(resolveActiveModel(catalogWithoutDefault, absentRef).entry).toEqual(none.entry);
  });
});
