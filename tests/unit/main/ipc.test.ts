import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APP_PROTOCOL,
  DEFAULT_SETTINGS,
  EMPTY_STORE,
  IPC_EVENT,
  IPC_INVOKE,
  PRELOAD_GLOBAL,
  STORE_LIMITS,
} from "../../../src/contract/types";
import type {
  IpcReply,
  Json,
  McpInfo,
  PreloadApi,
  RawFeed,
  RendererBoot,
  SpeechPayload,
  SpeechTrigger,
  StoreData,
  StoreMutation,
  WeatherView,
} from "../../../src/contract/types";
import { registerIpc } from "../../../src/main/ipc/register";
import type { IpcDeps, IpcRegistrar } from "../../../src/main/ipc/register";
import { createStoreService } from "../../../src/main/services/store-service";
import { exposePreloadApi } from "../../../src/preload/index";
import { getPreloadApi } from "../../../src/renderer/bridge/api";
import { isStoreData } from "../../../src/shared/guards/store";

const electron = vi.hoisted(() => ({
  contextBridge: { exposeInMainWorld: vi.fn<(name: string, api: PreloadApi) => void>() },
  ipcRenderer: {
    invoke: vi.fn<(channel: string, ...args: readonly unknown[]) => Promise<unknown>>().mockResolvedValue(null),
    on: vi.fn<(channel: string, listener: (event: object, payload: unknown) => void) => void>(),
  },
}));

vi.mock("electron", () => ({ contextBridge: electron.contextBridge, ipcRenderer: electron.ipcRenderer }));

const NOW_MS = new Date(2026, 11, 15, 10, 0, 0).getTime();

const SCHEDULE_ADD: Json = { op: "schedule.add", date: "2026-12-15", time: "10:00", title: "会議", category: "私用" };

const FORBIDDEN = { ok: false, code: "ipc-forbidden-sender" };
const INVALID = { ok: false, code: "ipc-invalid-payload" };

const SPEECH: SpeechPayload = {
  utteranceId: "u1",
  text: "こんにちは",
  expression: "happy",
  origin: "fixed",
  wav: new Uint8Array([1, 2, 3]),
  timeline: null,
  voiceStatus: "audio",
};
const WEATHER: WeatherView = {
  city: "東京",
  condition: "晴れ",
  icon: "clear",
  tempC: 12,
  humidityPct: 40,
  hourly: [],
  fetchedAt: "2026-12-15T09:00:00+09:00",
};
const FEEDS: readonly RawFeed[] = [{ url: "https://example.com/feed.xml", xml: "<rss/>" }];
const MCP_INFO: McpInfo = { state: "listening", url: "http://127.0.0.1:3000/mcp", token: "token-1" };
const MCP_REGENERATED: McpInfo = { ...MCP_INFO, token: "token-2" };
const BOOT: RendererBoot = { presence: { mode: "manual", intent: "attentive", onBattery: false }, link: "connected" };

const PRELOAD_API_KEYS: Readonly<Record<keyof PreloadApi, true>> = {
  storeSnapshot: true,
  storeMutate: true,
  speechRequest: true,
  weatherGet: true,
  newsRaw: true,
  mcpInfo: true,
  mcpRegenerateToken: true,
  windowHide: true,
  rendererReady: true,
  orcaOpen: true,
  onLinkChanged: true,
  onPresenceChanged: true,
  onStoreChanged: true,
  onSpeechPush: true,
};

const feedUrlsOf = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, index) => `https://example.com/${index}.xml`);

const settingsUpdate = (feedCount: number): Json => ({
  op: "settings.update",
  settings: { ...DEFAULT_SETTINGS, news: { feedUrls: feedUrlsOf(feedCount) } },
});

const createStore = async () => {
  const ids = { current: 0 };
  const writes: StoreData[] = [];
  const store = createStoreService({
    read: async () => ({ ok: true, value: null }),
    write: async (written) => {
      writes.push(written);
      return { ok: true, value: true };
    },
    validate: isStoreData,
    clock: { now: () => NOW_MS },
    newId: () => {
      ids.current += 1;
      return `id-${ids.current}`;
    },
  });
  await store.load();
  return { store, writes };
};

const harness = async () => {
  const { store, writes } = await createStore();
  const calls: string[] = [];
  const weatherRefreshes: boolean[] = [];
  const registered: string[] = [];
  const handlers = new Map<string, Parameters<IpcRegistrar["handle"]>[1]>();
  const ipc: IpcRegistrar = {
    handle: (channel, listener) => {
      registered.push(channel);
      handlers.set(channel, listener);
    },
  };
  const deps: IpcDeps = {
    store: {
      snapshot: () => {
        calls.push("store.snapshot");
        return store.snapshot();
      },
      mutate: (mutation) => {
        calls.push("store.mutate");
        return store.mutate(mutation);
      },
    },
    speech: {
      request: async () => {
        calls.push("speech.request");
        return SPEECH;
      },
    },
    weather: {
      get: async (refresh) => {
        calls.push("weather.get");
        weatherRefreshes.push(refresh);
        return { ok: true, value: WEATHER };
      },
    },
    news: {
      fetch: async () => {
        calls.push("news.fetch");
        return { ok: true, value: FEEDS };
      },
    },
    mcpInfo: async () => {
      calls.push("mcpInfo");
      return MCP_INFO;
    },
    mcpRegenerateToken: async () => {
      calls.push("mcpRegenerateToken");
      return MCP_REGENERATED;
    },
    windowHide: () => {
      calls.push("windowHide");
    },
    rendererReady: () => {
      calls.push("rendererReady");
      return BOOT;
    },
    orcaOpen: async () => {
      calls.push("orcaOpen");
      return { ok: true, value: true };
    },
  };
  registerIpc(ipc, deps);
  const call = async (channel: string, payload: Json = null, url: string | null = APP_PROTOCOL.entry): Promise<IpcReply | undefined> =>
    handlers.get(channel)?.({ senderFrame: url === null ? null : { url } }, payload);
  return { store, writes, calls, weatherRefreshes, registered, call };
};

const expose = (): readonly { readonly name: string; readonly api: PreloadApi }[] => {
  electron.contextBridge.exposeInMainWorld.mockClear();
  exposePreloadApi();
  return electron.contextBridge.exposeInMainWorld.mock.calls.map(([name, api]) => ({ name, api }));
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("registerIpc: store:mutate", () => {
  it("ts-ipc-mutate: アプリの画面からの store:mutate は保存データを変え、新しい保存データを返す", async () => {
    const { call } = await harness();
    const result = await call(IPC_INVOKE.storeMutate, SCHEDULE_ADD);
    expect(result).toEqual({
      ok: true,
      value: expect.objectContaining({ schedule: [expect.objectContaining({ title: "会議" })] }),
    });
  });

  it.each([
    { name: "型の違う欄", channel: IPC_INVOKE.storeMutate, payload: { op: "schedule.add", date: "2026-12-15", time: "10:00", title: 1, category: "私用" } },
    { name: "未知の op", channel: IPC_INVOKE.storeMutate, payload: { op: "drop" } },
    { name: "オブジェクトでない値", channel: IPC_INVOKE.storeMutate, payload: "schedule.add" },
    { name: "未知の kind の speech:request", channel: IPC_INVOKE.speechRequest, payload: { kind: "x" } },
    { name: "消した操作 login.claim", channel: IPC_INVOKE.storeMutate, payload: { op: "login.claim" } },
    { name: "消したきっかけ fall", channel: IPC_INVOKE.speechRequest, payload: { kind: "fall" } },
    { name: "消したきっかけ login-claimed", channel: IPC_INVOKE.speechRequest, payload: { kind: "login-claimed" } },
  ])("ts-ipc-invalid: 型に合わない引数（$name）は ipc-invalid-payload で、保存データは変わらず、services は呼ばれない", async ({ channel, payload }) => {
    const { store, calls, call } = await harness();
    const result = await call(channel, payload);
    expect([result, store.snapshot().schedule.length]).toEqual([INVALID, 0]);
    expect(calls).toEqual([]);
  });

  it("ts-ipc-invalid: feedUrls が STORE_LIMITS.feedUrls 件の settings.update は、保存データを変え、1 回保存する", async () => {
    const { writes, call } = await harness();
    const result = await call(IPC_INVOKE.storeMutate, settingsUpdate(STORE_LIMITS.feedUrls));
    expect([result, writes.length]).toEqual([
      {
        ok: true,
        value: expect.objectContaining({
          settings: expect.objectContaining({ news: { feedUrls: feedUrlsOf(STORE_LIMITS.feedUrls) } }),
        }),
      },
      1,
    ]);
  });

  it("ts-ipc-invalid: feedUrls が STORE_LIMITS.feedUrls + 1 件の settings.update は ipc-invalid-payload で、services を呼ばず、保存データも保存先も変わらない", async () => {
    const { store, writes, calls, call } = await harness();
    const result = await call(IPC_INVOKE.storeMutate, settingsUpdate(STORE_LIMITS.feedUrls + 1));
    expect([result, calls, writes.length, store.snapshot().settings]).toEqual([INVALID, [], 0, EMPTY_STORE.settings]);
  });

  it.each([
    { name: "ほかの URL", url: "https://example.com/" },
    { name: "アプリの別のページ", url: "app://room/renderer/other.html" },
    { name: "フレームが無い", url: null },
  ])("ts-ipc-forbidden: $name のフレームからの呼び出しは ipc-forbidden-sender で、処理をしない", async ({ url }) => {
    const { calls, call } = await harness();
    const result = await call(IPC_INVOKE.storeMutate, SCHEDULE_ADD, url);
    const mutateCalls = calls.filter((name) => name === "store.mutate").length;
    expect([result, mutateCalls]).toEqual([FORBIDDEN, 0]);
  });

  it.each(Object.values(IPC_INVOKE))("ts-ipc-forbidden: %s も、ほかの URL のフレームからは処理をしない", async (channel) => {
    const { calls, call } = await harness();
    const result = await call(channel, null, "https://example.com/");
    expect([result, calls]).toEqual([FORBIDDEN, []]);
  });
});

describe("registerIpc: IPC_INVOKE の受け口", () => {
  it.each([
    { channel: IPC_INVOKE.storeSnapshot, payload: null, expected: EMPTY_STORE, called: "store.snapshot" },
    { channel: IPC_INVOKE.speechRequest, payload: { kind: "tap" }, expected: { ok: true, value: SPEECH }, called: "speech.request" },
    { channel: IPC_INVOKE.weatherGet, payload: false, expected: { ok: true, value: WEATHER }, called: "weather.get" },
    { channel: IPC_INVOKE.newsRaw, payload: null, expected: { ok: true, value: FEEDS }, called: "news.fetch" },
    { channel: IPC_INVOKE.mcpInfo, payload: null, expected: MCP_INFO, called: "mcpInfo" },
    { channel: IPC_INVOKE.mcpRegenerateToken, payload: null, expected: MCP_REGENERATED, called: "mcpRegenerateToken" },
    { channel: IPC_INVOKE.windowHide, payload: null, expected: null, called: "windowHide" },
    { channel: IPC_INVOKE.rendererReady, payload: null, expected: BOOT, called: "rendererReady" },
    { channel: IPC_INVOKE.orcaOpen, payload: null, expected: { ok: true, value: true }, called: "orcaOpen" },
  ] satisfies readonly { readonly channel: string; readonly payload: Json; readonly expected: IpcReply; readonly called: string }[])(
    "ts-ipc-channels: $channel は対応する口を 1 回だけ呼び、その結果を返す",
    async ({ channel, payload, expected, called }) => {
      const { calls, call } = await harness();
      const result = await call(channel, payload);
      expect([result, calls]).toEqual([expected, [called]]);
    },
  );
});

describe("registerIpc: feed:weather", () => {
  it("tm-ipc-weather-refresh: 真偽値の refresh を、その値のまま天気のサービスへ渡す", async () => {
    const { weatherRefreshes, call } = await harness();
    await call(IPC_INVOKE.weatherGet, false);
    await call(IPC_INVOKE.weatherGet, true);
    expect(weatherRefreshes).toEqual([false, true]);
  });

  it.each([
    { name: "null", payload: null },
    { name: "数値", payload: 1 },
    { name: "文字列", payload: "true" },
    { name: "オブジェクト", payload: { refresh: true } },
  ] satisfies readonly { readonly name: string; readonly payload: Json }[])(
    "tm-ipc-weather-invalid: 真偽値でない引数（$name）は ipc-invalid-payload で、天気のサービスを呼ばない",
    async ({ payload }) => {
      const { calls, call } = await harness();
      const reply = await call(IPC_INVOKE.weatherGet, payload);
      expect({ reply, calls }).toEqual({ reply: INVALID, calls: [] });
    },
  );
});

describe("preload と bridge", () => {
  it("ts-ipc-channels: IPC_INVOKE の 10 個のチャンネルすべてに受け口が登録され、preload の公開する関数名と一致する", async () => {
    const { registered } = await harness();
    const exposedKeys = expose().flatMap(({ api }) => Object.keys(api));
    const preloadApiKeys = Object.keys(PRELOAD_API_KEYS);
    expect([registered.toSorted(), exposedKeys.toSorted()]).toEqual([Object.values(IPC_INVOKE).toSorted(), preloadApiKeys.toSorted()]);
  });

  it("ts-ipc-channels: PreloadApi は PRELOAD_GLOBAL の名前で、関数だけを公開し、ipcRenderer を公開しない", () => {
    const exposures = expose();
    expect(exposures.map(({ name }) => name)).toEqual([PRELOAD_GLOBAL]);
    const values = exposures.flatMap(({ api }) => Object.values(api));
    expect(values.every((value) => typeof value === "function")).toBe(true);
    expect(values).not.toContain(electron.ipcRenderer);
  });

  const MUTATION: StoreMutation = { op: "notice.read-all" };
  const TRIGGER: SpeechTrigger = { kind: "tap" };

  it.each([
    { channel: IPC_INVOKE.storeSnapshot, args: [], call: (api: PreloadApi) => api.storeSnapshot() },
    { channel: IPC_INVOKE.storeMutate, args: [MUTATION], call: (api: PreloadApi) => api.storeMutate(MUTATION) },
    { channel: IPC_INVOKE.speechRequest, args: [TRIGGER], call: (api: PreloadApi) => api.speechRequest(TRIGGER) },
    { channel: IPC_INVOKE.weatherGet, args: [true], call: (api: PreloadApi) => api.weatherGet(true) },
    { channel: IPC_INVOKE.newsRaw, args: [], call: (api: PreloadApi) => api.newsRaw() },
    { channel: IPC_INVOKE.mcpInfo, args: [], call: (api: PreloadApi) => api.mcpInfo() },
    { channel: IPC_INVOKE.mcpRegenerateToken, args: [], call: (api: PreloadApi) => api.mcpRegenerateToken() },
    { channel: IPC_INVOKE.windowHide, args: [], call: (api: PreloadApi) => api.windowHide() },
    { channel: IPC_INVOKE.rendererReady, args: [], call: (api: PreloadApi) => api.rendererReady() },
    { channel: IPC_INVOKE.orcaOpen, args: [], call: (api: PreloadApi) => api.orcaOpen() },
  ])("ts-ipc-channels: preload の関数は $channel を引数つきで invoke する", async ({ channel, args, call }) => {
    const [exposure] = expose();
    expect(exposure).toBeDefined();
    if (exposure === undefined) return;
    electron.ipcRenderer.invoke.mockClear();
    await call(exposure.api);
    expect(electron.ipcRenderer.invoke.mock.calls).toEqual([[channel, ...args]]);
  });

  it.each([
    { channel: IPC_EVENT.linkChanged, payload: "connected", subscribe: (api: PreloadApi, listener: (payload: unknown) => void) => api.onLinkChanged(listener) },
    { channel: IPC_EVENT.presenceChanged, payload: BOOT.presence, subscribe: (api: PreloadApi, listener: (payload: unknown) => void) => api.onPresenceChanged(listener) },
    { channel: IPC_EVENT.storeChanged, payload: EMPTY_STORE, subscribe: (api: PreloadApi, listener: (payload: unknown) => void) => api.onStoreChanged(listener) },
    { channel: IPC_EVENT.speechPush, payload: SPEECH, subscribe: (api: PreloadApi, listener: (payload: unknown) => void) => api.onSpeechPush(listener) },
  ])("ts-ipc-channels: preload の聞き手は $channel を購読し、通知の値だけを受け取る", ({ channel, payload, subscribe }) => {
    const [exposure] = expose();
    expect(exposure).toBeDefined();
    if (exposure === undefined) return;
    electron.ipcRenderer.on.mockClear();
    const received: unknown[] = [];
    subscribe(exposure.api, (value) => {
      received.push(value);
    });
    const [registration] = electron.ipcRenderer.on.mock.calls;
    expect(registration?.[0]).toBe(channel);
    registration?.[1]({ sender: "main" }, payload);
    expect(received).toEqual([payload]);
  });

  it("ts-ipc-channels: getPreloadApi は window の PRELOAD_GLOBAL を返し、無ければ起動を止める", () => {
    const published = {} as PreloadApi;
    vi.stubGlobal("window", { [PRELOAD_GLOBAL]: published });
    expect(getPreloadApi()).toBe(published);
    vi.stubGlobal("window", {});
    expect(() => getPreloadApi()).toThrow();
  });
});
