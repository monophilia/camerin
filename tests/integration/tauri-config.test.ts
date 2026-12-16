import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_ID, RELAY, TAURI_CONTENT_SECURITY_POLICY, WINDOW } from "../../src/contract/types";
import viteConfig from "../../vite.config";

const VITE_DEFAULT_ASSETS_DIR = "assets";

type JsonRecord = { readonly [key: string]: unknown };

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const field = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined);

const readConf = (): unknown =>
  JSON.parse(readFileSync(new URL("../../src-tauri/tauri.conf.json", import.meta.url), "utf8"));

const firstWindow = (conf: unknown): unknown => {
  const windows = field(field(conf, "app"), "windows");
  return Array.isArray(windows) ? windows[0] : undefined;
};

describe("tauri.conf.json", () => {
  it("csp は契約の TAURI_CONTENT_SECURITY_POLICY と同じ", () => {
    const conf = readConf();
    expect(field(field(field(conf, "app"), "security"), "csp")).toBe(TAURI_CONTENT_SECURITY_POLICY);
  });

  it("identifier は APP_ID", () => {
    expect(field(readConf(), "identifier")).toBe(APP_ID);
  });

  it("main ウィンドウの大きさ・非表示・backgroundThrottling が契約どおり", () => {
    const win = firstWindow(readConf());
    expect(field(win, "label")).toBe("main");
    expect(field(win, "width")).toBe(WINDOW.widthPx);
    expect(field(win, "height")).toBe(WINDOW.heightPx);
    expect(field(win, "minWidth")).toBe(WINDOW.minWidthPx);
    expect(field(win, "minHeight")).toBe(WINDOW.minHeightPx);
    expect(field(win, "visible")).toBe(false);
    expect(field(win, "backgroundThrottling")).toBe("disabled");
  });
});

describe("vite.config.ts", () => {
  it("画面のビルドの JS・CSS の置き場は、中継サーバーのアセットの経路（RELAY.assetsPrefix）と重ならない", () => {
    const overlaps = ["production", "e2e"].map((mode) => {
      const dir = field(field(viteConfig({ mode, command: "build" }), "build"), "assetsDir");
      return `/${typeof dir === "string" ? dir : VITE_DEFAULT_ASSETS_DIR}/`.startsWith(RELAY.assetsPrefix);
    });
    expect(overlaps).toEqual([false, false]);
  });
});
