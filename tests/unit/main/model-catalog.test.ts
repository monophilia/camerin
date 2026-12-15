import { copyFile, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { FIELD_CHAR_LIMITS, MODEL_FILES } from "../../../src/contract/types";
import type { LogFields, Logger, ModelSource } from "../../../src/contract/types";
import { createModelCatalog } from "../../../src/main/services/model-catalog";
import type { ModelFileRead, ModelFolderPort } from "../../../src/shared/model/check";
import { materializeFixtureModel } from "../../helpers/model-fixtures";

type LogLine = { readonly level: "info" | "error"; readonly event: string; readonly fields: LogFields };
type Dirs = Readonly<Record<ModelSource, readonly string[]>>;
type Folders = Readonly<Record<string, ModelFolderPort>>;

const USER_DIR = join(tmpdir(), "character-room-user-data", "models");
const DEFAULT_BACKGROUND_URL = "app://room/assets/background/room_bg.jpg";
const backgroundFile = fileURLToPath(new URL("../../../assets/background/room_bg.jpg", import.meta.url));

const MISSING: ModelFileRead = { kind: "missing" };
const EMPTY_FOLDER: ModelFolderPort = { insideRoot: () => Promise.resolve(true), read: () => Promise.resolve(MISSING) };

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const tempBase = async (): Promise<string> => {
  const base = await mkdtemp(join(tmpdir(), "model-catalog-"));
  tempDirs.push(base);
  return base;
};

const folderAt = (dir: string): ModelFolderPort => ({
  insideRoot: () => Promise.resolve(true),
  read: async (relativePath, maxBytes): Promise<ModelFileRead> => {
    const path = join(dir, relativePath);
    const info = await stat(path).catch(() => null);
    if (info === null || !info.isFile()) return MISSING;
    return info.size > maxBytes ? { kind: "too-large", size: info.size } : { kind: "ok", bytes: new Uint8Array(await readFile(path)) };
  },
});

const spyLogger = (): { readonly lines: LogLine[]; readonly logger: Logger } => {
  const lines: LogLine[] = [];
  return {
    lines,
    logger: {
      info: (event, fields) => {
        lines.push({ level: "info", event, fields });
      },
      error: (event, fields) => {
        lines.push({ level: "error", event, fields });
      },
    },
  };
};

const buildCatalog = (dirs: Dirs, folders: Folders = {}) => {
  const { lines, logger } = spyLogger();
  const opened: string[] = [];
  const catalog = createModelCatalog({
    listDirs: (source) => Promise.resolve(dirs[source]),
    folder: (source, name) => {
      opened.push(`${source}:${name}`);
      return folders[`${source}:${name}`] ?? EMPTY_FOLDER;
    },
    userDir: USER_DIR,
    logger,
  });
  return { catalog, lines, opened };
};

const userNames = (count: number): readonly string[] => Array.from({ length: count }, (_, index) => `m${String(index).padStart(2, "0")}`);

describe("createModelCatalog", () => {
  it("tm-catalog-order: 内蔵が先で、ユーザーは UTF-16 の昇順に並び、rootUrl は source と id の URL、userDir は渡した絶対パスのまま", async () => {
    const { catalog } = buildCatalog({ builtin: ["violet-gothic"], user: ["zeta", "Alpha", "mini"] });

    const result = await catalog.list();

    expect(result.entries.map(({ ref }) => `${ref.source}:${ref.id}`)).toEqual(["builtin:violet-gothic", "user:Alpha", "user:mini", "user:zeta"]);
    expect(result.entries.map(({ rootUrl }) => rootUrl)).toEqual([
      "app://room/models/builtin/violet-gothic/",
      "app://room/models/user/Alpha/",
      "app://room/models/user/mini/",
      "app://room/models/user/zeta/",
    ]);
    expect(result.userDir).toBe(USER_DIR);
  });

  it.each([
    { count: 51, skipped: ["m50"] },
    { count: 50, skipped: [] },
  ])("tm-catalog-limit: ユーザーのモデルが $count 個なら、並べた先頭から 50 個だけを調べて出し、残りの名前をログに書く", async ({ count, skipped }) => {
    const { catalog, lines, opened } = buildCatalog({ builtin: [], user: [...userNames(count)].reverse() });

    const result = await catalog.list();
    const skippedLogs = lines.filter(({ event }) => event === "model.skipped");

    expect([result.entries.length, skippedLogs.length]).toEqual([50, skipped.length]);
    expect(skippedLogs.map(({ level, fields }) => [level, fields])).toEqual(skipped.map((id) => ["info", { source: "user", id }]));
    expect(opened).toEqual(userNames(50).map((id) => `user:${id}`));
  });

  it("tm-catalog-limit: モデルのフォルダは内蔵とユーザーをまたいで 1 つずつ順に読み、並行に読まない", async () => {
    const reading = { active: 0, peak: 0 };
    const tracked: ModelFolderPort = {
      insideRoot: async () => {
        reading.active += 1;
        reading.peak = Math.max(reading.peak, reading.active);
        await new Promise((resolve) => setTimeout(resolve, 0));
        reading.active -= 1;
        return true;
      },
      read: () => Promise.resolve(MISSING),
    };
    const { catalog } = buildCatalog(
      { builtin: ["a"], user: ["b", "c"] },
      { "builtin:a": tracked, "user:b": tracked, "user:c": tracked },
    );

    const result = await catalog.list();

    expect([result.entries.length, reading.peak]).toEqual([3, 1]);
  });

  it("tm-catalog-invalid: 違反のあるモデルは invalid で、problem は最初の違反の kind、displayName は model.json の名前になり、ログは source・id・kind の 1 行だけ", async () => {
    const base = await tempBase();
    const folder = await materializeFixtureModel("broken-clip-cycle", base);
    const { catalog, lines } = buildCatalog({ builtin: [], user: ["broken-clip-cycle"] }, { "user:broken-clip-cycle": folderAt(folder) });

    const { entries } = await catalog.list();

    expect(entries.map(({ state, problem, displayName }) => [state, problem, displayName])).toEqual([["invalid", "clip-chain", "Broken Clip Cycle"]]);
    expect(lines).toEqual([{ level: "info", event: "model.invalid", fields: { source: "user", id: "broken-clip-cycle", kind: "clip-chain" } }]);
  });

  it("tm-catalog-invalid: model.json が読めないモデルの displayName はフォルダの名前で、FIELD_CHAR_LIMITS.displayName で切る", async () => {
    const longName = "x".repeat(FIELD_CHAR_LIMITS.displayName + 60);
    const { catalog } = buildCatalog({ builtin: [], user: ["ghost", longName] });

    const entries = (await catalog.list()).entries;

    expect(entries.map(({ state, problem, displayName }) => [state, problem, displayName])).toEqual([
      ["invalid", "file-missing", "ghost"],
      ["invalid", "model-name-invalid", "x".repeat(FIELD_CHAR_LIMITS.displayName)],
    ]);
  });

  it("tm-catalog-background: ready で room_bg.jpg を持つモデルだけ rootUrl + room_bg.jpg で、持たないモデルと invalid のモデルは既定の背景", async () => {
    const base = await tempBase();
    const withBgFolder = await materializeFixtureModel("mini-costume", join(base, "with"));
    const withoutBgFolder = await materializeFixtureModel("mini-costume", join(base, "without"));
    const brokenFolder = await materializeFixtureModel("broken-clip-cycle", join(base, "broken"));
    await copyFile(backgroundFile, join(withBgFolder, MODEL_FILES.background));
    await copyFile(backgroundFile, join(brokenFolder, MODEL_FILES.background));
    const { catalog } = buildCatalog(
      { builtin: [], user: ["broken", "with-bg", "without-bg"] },
      { "user:with-bg": folderAt(withBgFolder), "user:without-bg": folderAt(withoutBgFolder), "user:broken": folderAt(brokenFolder) },
    );

    const { entries } = await catalog.list();

    expect(entries.map(({ ref, state, backgroundUrl }) => [ref.id, state, backgroundUrl])).toEqual([
      ["broken", "invalid", DEFAULT_BACKGROUND_URL],
      ["with-bg", "ready", "app://room/models/user/with-bg/room_bg.jpg"],
      ["without-bg", "ready", DEFAULT_BACKGROUND_URL],
    ]);  });
});
