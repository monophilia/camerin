import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, onTestFinished } from "vitest";
import type { Logger } from "../../src/contract/types";
import { createModelWiring } from "../../src/main/app/model-wiring";
import { materializeFixtureModel } from "../helpers/model-fixtures";

const DEFAULT_MODEL_DIR = fileURLToPath(new URL("../../assets/models/violet-gothic", import.meta.url));

const silentLogger: Logger = { info: () => undefined, error: () => undefined };

const makeWorld = async () => {
  const base = await mkdtemp(join(tmpdir(), "character-room-model-wiring-"));
  onTestFinished(() => rm(base, { recursive: true, force: true }));
  const assetRoot = join(base, "assets");
  const userData = join(base, "userData");
  await mkdir(userData, { recursive: true });
  await cp(DEFAULT_MODEL_DIR, join(assetRoot, "models", "violet-gothic"), { recursive: true });
  return { assetRoot, userData, userModels: join(userData, "models") };
};

const recordingOpener = () => {
  const calls: { readonly path: string; readonly existed: boolean }[] = [];
  const open = async (path: string): Promise<string> => {
    calls.push({ path, existed: existsSync(path) });
    return "";
  };
  return { calls, open };
};

describe("createModelWiring", () => {
  it("ti-model-wiring: 内蔵の根とユーザーの根のモデルが、どちらも ready で内蔵、ユーザーの順に並び、userDir は userData のモデルのフォルダ", async () => {
    const { assetRoot, userData, userModels } = await makeWorld();
    await materializeFixtureModel("mini-costume", userModels);
    const { open } = recordingOpener();

    const catalog = await createModelWiring({ assetRoot, userData, logger: silentLogger, open }).list();

    expect(catalog.entries.map(({ ref, state }) => `${ref.source}:${ref.id}:${state}`)).toEqual([
      "builtin:violet-gothic:ready",
      "user:mini-costume:ready",
    ]);
    expect(catalog.userDir).toBe(userModels);
  });

  it("ti-model-wiring: ユーザーのモデルのフォルダは、一覧では作らず、openFolder が作ってから開く口にそのパスを渡す", async () => {
    const { assetRoot, userData, userModels } = await makeWorld();
    const { calls, open } = recordingOpener();
    const models = createModelWiring({ assetRoot, userData, logger: silentLogger, open });

    const catalog = await models.list();
    const existsAfterList = existsSync(userModels);
    const opened = await models.openFolder();

    expect(catalog.entries.map(({ ref, state }) => `${ref.source}:${ref.id}:${state}`)).toEqual(["builtin:violet-gothic:ready"]);
    expect(existsAfterList).toBe(false);
    expect(opened).toEqual({ ok: true, value: true });
    expect(calls).toEqual([{ path: userModels, existed: true }]);
  });
});
