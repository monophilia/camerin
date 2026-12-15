import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL, MODEL_CATALOG, MODEL_FILES } from "../../../src/contract/types";
import type { FrontRigJson, ModelMetaJson, SideRigJson } from "../../../src/contract/types";
import { isFrontRigJson, isModelMetaJson, isSideRigJson } from "../../../src/shared/guards/rig";

const defaultModelDir = join(fileURLToPath(new URL("../../../assets", import.meta.url)), MODEL_CATALOG.builtinDir, DEFAULT_MODEL.id);

const readModelJson = (file: string) => JSON.parse(readFileSync(join(defaultModelDir, file), "utf8"));

const omitKey = (record: object, key: string) => Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));

describe("モデルの定義ファイルの型ガード", () => {
  const meta: ModelMetaJson = readModelJson(MODEL_FILES.meta);
  const front: FrontRigJson = readModelJson(MODEL_FILES.front);
  const side: SideRigJson = readModelJson(MODEL_FILES.side);

  it("tsh-guard-shapes: 移行した 3 つの定義ファイルは型ガードを通り、schema 2 の rig.json は通らない", () => {
    const oldFront = { ...front, schema: 2 };
    expect([isFrontRigJson(front), isSideRigJson(side), isModelMetaJson(meta), isFrontRigJson(oldFront)]).toEqual([true, true, true, false]);
  });

  it("tsh-guard-shapes: schema 1 の side_rig.json と displayName の無い model.json は型ガードを通らない", () => {
    const oldSide = { ...side, schema: 1 };
    const unnamedMeta = omitKey(meta, "displayName");
    expect([isSideRigJson(oldSide), isModelMetaJson(unnamedMeta)]).toEqual([false, false]);
  });
});
