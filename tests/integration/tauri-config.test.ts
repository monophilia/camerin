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

const readTauriFile = (path: string): string =>
  readFileSync(new URL(`../../src-tauri/${path}`, import.meta.url), "utf8");

const readMobileCapability = (): unknown => JSON.parse(readTauriFile("capabilities/mobile.json"));

const permissionIdentifier = (permission: unknown): unknown =>
  typeof permission === "string" ? permission : field(permission, "identifier");

const mobilePermissionIds = (): readonly unknown[] => {
  const permissions = field(readMobileCapability(), "permissions");
  return Array.isArray(permissions) ? permissions.map(permissionIdentifier) : [];
};

const DESKTOP_ONLY_PERMISSIONS = [
  "allow-set-tray-title",
  "allow-show-window",
  "allow-hide-window",
  "allow-quit-app",
  "allow-open-orca-app",
  "allow-open-models-folder",
];

const readDesktopCapability = (): unknown => JSON.parse(readTauriFile("capabilities/desktop.json"));

const desktopPermissionIds = (): readonly unknown[] => {
  const permissions = field(readDesktopCapability(), "permissions");
  return Array.isArray(permissions) ? permissions.map(permissionIdentifier) : [];
};

describe("デスクトップの設定", () => {
  it("desktop.json の platforms は macOS で、main ウィンドウに与える", () => {
    expect({
      platforms: field(readDesktopCapability(), "platforms"),
      windows: field(readDesktopCapability(), "windows"),
    }).toEqual({ platforms: ["macOS"], windows: ["main"] });
  });

  it("tauri.macos.conf.json の minimumSystemVersion は 14.0（wry が inactiveSchedulingPolicy を設定する版）", () => {
    const macos = JSON.parse(readTauriFile("tauri.macos.conf.json"));
    expect(field(field(field(macos, "bundle"), "macOS"), "minimumSystemVersion")).toBe("14.0");
  });

  it("desktop.json は Tauri のイベントの購読（core:event:default）を許可する", () => {
    expect(desktopPermissionIds()).toContain("core:event:default");
  });

  it("desktop.json は画面が使う全コマンドと中継の起動を許可する", () => {
    expect(desktopPermissionIds()).toEqual(
      expect.arrayContaining([
        "allow-platform-info",
        ...DESKTOP_ONLY_PERMISSIONS,
        "allow-load-connection",
        "allow-save-connection",
        "allow-relay-endpoint",
        "shell:allow-spawn",
        "websocket:default",
      ]),
    );
  });
});

describe("モバイルの設定", () => {
  it("mobile.json の platforms は iOS と android", () => {
    expect(field(readMobileCapability(), "platforms")).toEqual(["iOS", "android"]);
  });

  it("mobile.json はデスクトップだけのコマンドと shell の許可を持たない", () => {
    const ids = mobilePermissionIds();
    expect(ids.some((id) => DESKTOP_ONLY_PERMISSIONS.includes(String(id)))).toBe(false);
    expect(ids.some((id) => String(id).startsWith("shell:"))).toBe(false);
  });

  it("mobile.json は接続の 3 コマンドと platform_info を許可する", () => {
    expect(mobilePermissionIds()).toEqual(
      expect.arrayContaining([
        "allow-platform-info",
        "allow-load-connection",
        "allow-save-connection",
        "allow-relay-endpoint",
      ]),
    );
  });

  it.each(["tauri.ios.conf.json", "tauri.android.conf.json"])("%s のウィンドウは visible true", (name) => {
    expect(field(firstWindow(JSON.parse(readTauriFile(name))), "visible")).toBe(true);
  });

  it("Info.ios.plist は NSLocalNetworkUsageDescription を持つ", () => {
    expect(readTauriFile("Info.ios.plist")).toContain("<key>NSLocalNetworkUsageDescription</key>");
  });
});
