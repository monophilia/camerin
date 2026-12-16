import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, it } from "vitest";
import type { ConnectionConfig } from "../../../src/contract/types";
import { createTauriPlatform } from "../../../src/renderer/platform/tauri";

type Call = { readonly cmd: string; readonly payload: unknown };

const REMOTE: ConnectionConfig = { mode: "remote", url: "https://relay.example.com", token: "x".repeat(43) };
const LOCAL: ConnectionConfig = { mode: "local", url: "", token: "" };

const install = (kind: string, connection: { current: ConnectionConfig | null }): Call[] => {
  const calls: Call[] = [];
  mockIPC(
    (cmd, payload) => {
      calls.push({ cmd, payload });
      return cmd === "platform_info" ? { kind } : cmd === "load_connection" ? connection.current : cmd === "save_connection" ? null : null;
    },
    { shouldMockEvents: true },
  );
  return calls;
};

afterEach(() => clearMocks());

describe("tp-tauri", () => {
  it("mobile は capabilities がすべて false で、setTrayTitle は invoke しない", async () => {
    const calls = install("mobile", { current: null });
    const platform = await createTauriPlatform();
    expect(platform.capabilities()).toEqual({
      presence: false,
      tray: false,
      localRelay: false,
      openModelsFolder: false,
      openOrcaApp: false,
      windowControl: false,
    });
    await platform.setTrayTitle("t");
    expect(calls.map((call) => call.cmd)).not.toContain("set_tray_title");
  });

  it("desktop は mode が remote なら openModelsFolder だけ false", async () => {
    install("desktop", { current: REMOTE });
    const platform = await createTauriPlatform();
    expect(platform.capabilities()).toEqual({
      presence: true,
      tray: true,
      localRelay: true,
      openModelsFolder: false,
      openOrcaApp: true,
      windowControl: true,
    });
  });

  it("saveConnection が成功すると読み直して openModelsFolder が替わる", async () => {
    const connection: { current: ConnectionConfig | null } = { current: REMOTE };
    const calls = install("desktop", connection);
    const platform = await createTauriPlatform();
    expect(platform.capabilities().openModelsFolder).toBe(false);
    connection.current = LOCAL;
    expect(await platform.saveConnection(LOCAL)).toEqual({ ok: true, value: true });
    expect(platform.capabilities().openModelsFolder).toBe(true);
    expect(calls.filter((call) => call.cmd === "load_connection")).toHaveLength(2);
  });

  it("relayEndpoint は relay_endpoint を invoke する", async () => {
    const calls = install("desktop", { current: LOCAL });
    const platform = await createTauriPlatform();
    await platform.relayEndpoint();
    expect(calls.map((call) => call.cmd)).toContain("relay_endpoint");
  });
});

describe("tp-open-external", () => {
  it("https だけを開き、それ以外は開かず open-failed", async () => {
    const calls = install("desktop", { current: LOCAL });
    const platform = await createTauriPlatform();
    expect(await platform.openExternal("https://example.com")).toEqual({ ok: true, value: true });
    expect(calls.filter((call) => call.cmd === "plugin:opener|open_url")).toHaveLength(1);
    for (const url of ["http://example.com", "javascript:alert(1)", "file:///etc", "not a url"]) {
      expect(await platform.openExternal(url)).toEqual({ ok: false, code: "open-failed" });
    }
    expect(calls.filter((call) => call.cmd === "plugin:opener|open_url")).toHaveLength(1);
  });
});
