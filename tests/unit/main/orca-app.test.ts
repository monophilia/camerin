import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../../src/contract/types";
import { openOrcaApp } from "../../../src/main/adapters/orca-app";

const APP_PATH = DEFAULT_SETTINGS.orca.appPath;
const NOT_AN_APP_PATH = "/Applications/Orca";

const createDeps = (existing: readonly string[], openResult = "") => {
  const opened: string[] = [];
  return {
    opened,
    deps: {
      exists: (path: string) => existing.includes(path),
      open: async (path: string) => {
        opened.push(path);
        return openResult;
      },
    },
  };
};

describe("openOrcaApp", () => {
  it("無いパス、.app で終わらないパスは orca-app-missing で、何も開かない", async () => {
    const fake = createDeps([NOT_AN_APP_PATH]);
    const missing = await openOrcaApp(APP_PATH, fake.deps);
    const notApp = await openOrcaApp(NOT_AN_APP_PATH, fake.deps);
    const openCalls = fake.opened.length;
    expect([missing, notApp, openCalls]).toEqual([
      { ok: false, code: "orca-app-missing" },
      { ok: false, code: "orca-app-missing" },
      0,
    ]);
  });

  it("在るアプリは、そのパスで開く", async () => {
    const fake = createDeps([APP_PATH]);
    const result = await openOrcaApp(APP_PATH, fake.deps);
    const opened = fake.opened;
    expect([result, opened]).toEqual([{ ok: true, value: true }, [APP_PATH]]);
  });

  it("開く処理が空でない文字列を返すと orca-app-missing", async () => {
    const fake = createDeps([APP_PATH], "failed to open");
    const result = await openOrcaApp(APP_PATH, fake.deps);
    expect([result, fake.opened]).toEqual([{ ok: false, code: "orca-app-missing" }, [APP_PATH]]);
  });
});
