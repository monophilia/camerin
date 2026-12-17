import { Channel, type InvokeArgs } from "@tauri-apps/api/core";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, it } from "vitest";
import type { ConnectionConfig, PlatformSocketHandlers } from "../../../src/contract/types";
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

const SOCKET_ID = 7;
const SOCKET_URL = "ws://127.0.0.1:8787/api/v1/events";
const PROTOCOLS = ["camerin.v1", "camerin.token.abc"] as const;

type Internals = { readonly runCallback: (id: number, data: unknown) => void };
type SocketHarness = { readonly calls: Call[]; readonly push: (message: unknown) => void };
type Recorded = { readonly handlers: PlatformSocketHandlers; readonly messages: string[]; readonly closes: number[] };

const internals = (): Internals => Reflect.get(window, "__TAURI_INTERNALS__");

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const installSocket = (behavior: { readonly early: readonly unknown[]; readonly sendFails: boolean }): SocketHarness => {
  const calls: Call[] = [];
  const channelRef: { current: number | null } = { current: null };
  const indexRef = { current: 0 };
  const push = (message: unknown): void => {
    const channel = channelRef.current;
    const index = indexRef.current;
    indexRef.current += 1;
    return channel === null ? undefined : internals().runCallback(channel, { index, message });
  };
  const connect = (payload: InvokeArgs | undefined): number => {
    const channel = payload === undefined ? undefined : Reflect.get(payload, "onMessage");
    channelRef.current = channel instanceof Channel ? channel.id : null;
    for (const message of behavior.early) {
      push(message);
    }
    return SOCKET_ID;
  };
  mockIPC(
    (cmd, payload) => {
      calls.push({ cmd, payload });
      switch (cmd) {
        case "platform_info":
          return { kind: "desktop" };
        case "plugin:websocket|connect":
          return connect(payload);
        case "plugin:websocket|send":
          return behavior.sendFails ? Promise.reject(`connection not found for the given id: ${SOCKET_ID}`) : null;
        default:
          return null;
      }
    },
    { shouldMockEvents: true },
  );
  return { calls, push };
};

const record = (): Recorded => {
  const messages: string[] = [];
  const closes: number[] = [];
  return {
    messages,
    closes,
    handlers: { onOpen: () => undefined, onMessage: (text) => void messages.push(text), onClose: () => void closes.push(closes.length + 1) },
  };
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

describe("tp-tauri-socket", () => {
  it("サブプロトコルを Sec-WebSocket-Protocol に載せて開き、Text を onMessage に渡し、Binary・Ping・Pong は無視する", async () => {
    const harness = installSocket({ early: [], sendFails: false });
    const platform = await createTauriPlatform();
    const recorded = record();
    const opened = await platform.openSocket(SOCKET_URL, PROTOCOLS, recorded.handlers);
    await settle();
    harness.push({ type: "Text", data: "first" });
    harness.push({ type: "Binary", data: [1] });
    harness.push({ type: "Ping", data: [] });
    harness.push({ type: "Pong", data: [] });
    harness.push({ type: "Text", data: "second" });
    await settle();
    const connect = harness.calls.find((call) => call.cmd === "plugin:websocket|connect")?.payload;
    const headers: [string, string][] = Reflect.get(Reflect.get(connect ?? {}, "config") ?? {}, "headers") ?? [];
    expect(opened.ok).toBe(true);
    expect(connect).toMatchObject({ url: SOCKET_URL });
    expect(headers.map(([name, value]) => [name.toLowerCase(), value])).toEqual([["sec-websocket-protocol", PROTOCOLS.join(", ")]]);
    expect(recorded.messages).toEqual(["first", "second"]);
    expect(recorded.closes).toEqual([]);
  });

  it.each([
    { name: "close フレーム", message: { type: "Close", data: { code: 1000, reason: "bye" } } },
    { name: "中身の無い close フレーム", message: { type: "Close", data: null } },
    { name: "切断のエラーの文字列", message: "WebSocket protocol error: Connection reset without closing handshake" },
  ])("$name を受けたら onClose を 1 回だけ呼ぶ", async ({ message }) => {
    const harness = installSocket({ early: [], sendFails: false });
    const platform = await createTauriPlatform();
    const recorded = record();
    await platform.openSocket(SOCKET_URL, PROTOCOLS, recorded.handlers);
    await settle();
    harness.push(message);
    harness.push(message);
    await settle();
    expect(recorded.closes).toEqual([1]);
  });

  it("connect の応答より先に Channel に届いた hello も、openSocket が返った後に onMessage へ渡す", async () => {
    const hello = '{"type":"hello"}';
    installSocket({ early: [{ type: "Text", data: hello }], sendFails: false });
    const platform = await createTauriPlatform();
    const resolvedRef = { current: false };
    const received: { readonly text: string; readonly resolved: boolean }[] = [];
    await platform
      .openSocket(SOCKET_URL, PROTOCOLS, {
        onOpen: () => undefined,
        onMessage: (text) => void received.push({ text, resolved: resolvedRef.current }),
        onClose: () => undefined,
      })
      .then(() => {
        resolvedRef.current = true;
      });
    await settle();
    expect(received).toEqual([{ text: hello, resolved: true }]);
  });

  it("send が失敗したら onClose を呼ぶ", async () => {
    const harness = installSocket({ early: [], sendFails: true });
    const platform = await createTauriPlatform();
    const recorded = record();
    const opened = await platform.openSocket(SOCKET_URL, PROTOCOLS, recorded.handlers);
    await settle();
    expect(opened.ok).toBe(true);
    opened.ok ? opened.value.send("ping") : undefined;
    await settle();
    expect(harness.calls.find((call) => call.cmd === "plugin:websocket|send")?.payload).toEqual({
      id: SOCKET_ID,
      message: { type: "Text", data: "ping" },
    });
    expect(recorded.closes).toEqual([1]);
  });
});
