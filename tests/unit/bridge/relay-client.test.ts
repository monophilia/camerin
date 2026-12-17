import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY_STORE, RELAY_CLIENT, RELAY_ROUTES } from "../../../src/contract/types";
import type {
  AttentionNotice,
  McpInfo,
  ModelCatalog,
  OrcaLinkState,
  PlaceCandidate,
  RawFeed,
  RelayConnectionState,
  RelayEndpoint,
  RoomApi,
  SpeechMeta,
  SpeechPayload,
  StoreData,
  TtsInstallStatus,
  WeatherView,
} from "../../../src/contract/types";
import { createApiRoutes } from "../../../src/main/http/api-routes";
import type { RelayApiDeps } from "../../../src/main/http/api-routes";
import { createRelayClient } from "../../../src/renderer/bridge/relay-client";
import { createFakePlatform, createFakeTimers, settle } from "../../helpers/fake-platform";
import type { FakePlatform } from "../../helpers/fake-platform";

const TOKEN = "client-token-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const NEW_TOKEN = "client-token-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const ENDPOINT: RelayEndpoint = { baseUrl: "http://127.0.0.1:47821", token: TOKEN };
const NEW_ENDPOINT: RelayEndpoint = { baseUrl: "http://192.168.0.120:47821", token: NEW_TOKEN };

const NEXT_STORE: StoreData = {
  ...EMPTY_STORE,
  todos: [{ id: "t1", title: "牛乳", memo: "", done: false, createdAt: "2026-12-17T09:00:00.000Z", sentAt: null }],
};
const TTS_STATUS: TtsInstallStatus = { phase: "absent", receivedBytes: 0, totalBytes: 0, failure: null, installedPaths: null };
const HELLO = { type: "hello", store: EMPTY_STORE, link: "connected", tts: TTS_STATUS } as const;
const WAV = new Uint8Array([82, 73, 70, 70, 1, 2, 3]);
const META: SpeechMeta = {
  utteranceId: "u/1",
  text: "こんにちは",
  expression: "happy",
  origin: "fixed",
  timeline: null,
  voiceStatus: "audio",
  audioPath: "/api/v1/speech/audio/u%2F1",
};
const SPOKEN: SpeechPayload = {
  utteranceId: "u/1",
  text: "こんにちは",
  expression: "happy",
  origin: "fixed",
  timeline: null,
  voiceStatus: "audio",
  wav: WAV,
};
const WEATHER: WeatherView = {
  city: "東京",
  condition: "晴れ",
  icon: "clear",
  tempC: 12,
  humidityPct: 40,
  hourly: [{ hour: 9, condition: "晴れ", icon: "clear", tempC: 10, precipPct: 0 }],
  fetchedAt: "2026-12-17T09:00:00.000Z",
};
const FEEDS: readonly RawFeed[] = [{ url: "https://example.com/rss", xml: "<rss/>" }];
const MCP_INFO: McpInfo = { state: "listening", url: "http://127.0.0.1:47821/mcp", token: "mcp-token" };
const CATALOG: ModelCatalog = {
  entries: [
    {
      ref: { source: "builtin", id: "camerin" },
      displayName: "Camerin",
      state: "ready",
      problem: null,
      rootUrl: "/assets/models/builtin/camerin/",
      backgroundUrl: "/assets/background.png",
    },
  ],
  userDir: "/models",
};
const PLACES: readonly PlaceCandidate[] = [{ label: "千代田", prefecture: "東京都", latitude: 35.68, longitude: 139.76 }];
const NOTICE: AttentionNotice = { kind: "question", title: "確認", body: null };
const MUTATION = { op: "todo.add", title: "牛乳", memo: "" } as const;

const STORE_URL = `${ENDPOINT.baseUrl}${RELAY_ROUTES.storeSnapshot.path}`;

const unused = async (): Promise<never> => {
  throw new Error("unused");
};

const relayApp = (overrides: Partial<RelayApiDeps> = {}) =>
  createApiRoutes({
    store: { snapshot: () => EMPTY_STORE, mutate: async () => ({ ok: true, value: NEXT_STORE }) },
    speech: { request: async () => ({ ...SPOKEN }) },
    weather: { get: async () => ({ ok: true, value: WEATHER }) },
    news: { fetch: async () => ({ ok: true, value: FEEDS }) },
    mcpInfo: async () => MCP_INFO,
    mcpRegenerate: async () => MCP_INFO,
    orcaSend: {
      sendChat: async () => ({ ok: true, value: true }),
      sendTodo: async () => ({ ok: true, value: true }),
      answer: async () => ({ ok: true, value: true }),
    },
    orcaWatch: () => undefined,
    postal: { lookup: async () => ({ ok: true, value: PLACES }) },
    ttsInstall: {
      status: async () => TTS_STATUS,
      start: async () => ({ ok: true, value: true }),
      cancel: () => undefined,
      remove: async () => ({ ok: true, value: true }),
    },
    models: { list: async () => CATALOG },
    clientReady: () => ({ presence: { mode: "manual", intent: "attentive", onBattery: false }, link: "connected" }),
    audio: { toMeta: () => META, get: (id) => (id === "u/1" ? WAV : null) },
    logger: { info: () => undefined, error: () => undefined },
    ...overrides,
  });

const start = async (endpoint: RelayEndpoint | null, prepare: (fake: FakePlatform) => void = () => undefined) => {
  const fake = createFakePlatform(endpoint);
  const clock = createFakeTimers();
  fake.respond.current = async (request) => relayApp().request(request);
  prepare(fake);
  const client = await createRelayClient({ platform: fake.platform, timers: clock.timers });
  await settle();
  const states: RelayConnectionState[] = [];
  client.api.onConnectionChanged((state) => states.push(state));
  return { fake, clock, client, api: client.api, states };
};

const startHeld = async () => {
  const fake = createFakePlatform(ENDPOINT);
  const clock = createFakeTimers();
  fake.respond.current = async (request) => relayApp().request(request);
  fake.holdEndpoint.current = true;
  const created = await Promise.race([createRelayClient({ platform: fake.platform, timers: clock.timers }), settle().then(() => null)]);
  const states: RelayConnectionState[] = [];
  created?.api.onConnectionChanged((state) => states.push(state));
  return { fake, clock, created, states };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("tb-rpc", () => {
  it("storeMutate は Authorization: Bearer <token> で POST /api/v1/store/mutate を呼び、Result を返す", async () => {
    const received: unknown[] = [];
    const { fake, api } = await start(ENDPOINT);
    fake.respond.current = async (request) =>
      relayApp({
        store: {
          snapshot: () => EMPTY_STORE,
          mutate: async (mutation) => {
            received.push(mutation);
            return { ok: true, value: NEXT_STORE };
          },
        },
      }).request(request);

    const result = await api.storeMutate(MUTATION);

    expect(result).toEqual({ ok: true, value: NEXT_STORE });
    expect(fake.requests.at(-1)).toMatchObject({
      url: `${ENDPOINT.baseUrl}${RELAY_ROUTES.storeMutate.path}`,
      method: "POST",
      authorization: `Bearer ${TOKEN}`,
    });
    expect(received).toEqual([MUTATION]);
  });

  const ROUTES: readonly {
    readonly name: string;
    readonly call: (api: RoomApi) => Promise<unknown>;
    readonly method: "GET" | "POST";
    readonly url: string;
    readonly body: unknown;
    readonly expected: unknown;
  }[] = [
    { name: "storeSnapshot", call: (api) => api.storeSnapshot(), method: "GET", url: "/api/v1/store", body: null, expected: EMPTY_STORE },
    { name: "storeMutate", call: (api) => api.storeMutate(MUTATION), method: "POST", url: "/api/v1/store/mutate", body: MUTATION, expected: NEXT_STORE },
    { name: "speechRequest", call: (api) => api.speechRequest({ kind: "tap" }), method: "POST", url: "/api/v1/speech/request", body: { kind: "tap" }, expected: SPOKEN },
    { name: "weatherGet(true)", call: (api) => api.weatherGet(true), method: "GET", url: "/api/v1/weather?refresh=1", body: null, expected: WEATHER },
    { name: "weatherGet(false)", call: (api) => api.weatherGet(false), method: "GET", url: "/api/v1/weather", body: null, expected: WEATHER },
    { name: "newsRaw", call: (api) => api.newsRaw(), method: "GET", url: "/api/v1/news/raw", body: null, expected: FEEDS },
    { name: "mcpInfo", call: (api) => api.mcpInfo(), method: "GET", url: "/api/v1/mcp/info", body: null, expected: MCP_INFO },
    { name: "mcpRegenerateToken", call: (api) => api.mcpRegenerateToken(), method: "POST", url: "/api/v1/mcp/regenerate-token", body: null, expected: MCP_INFO },
    { name: "clientReady", call: (api) => api.clientReady(), method: "POST", url: "/api/v1/client/ready", body: null, expected: { link: "connected" } },
    {
      name: "orcaSendChat",
      call: (api) => api.orcaSendChat({ chatId: "c1", text: "hi" }),
      method: "POST",
      url: "/api/v1/orca/send-chat",
      body: { chatId: "c1", text: "hi" },
      expected: true,
    },
    {
      name: "orcaAnswer",
      call: (api) => api.orcaAnswer({ questionId: "q1", selected: [0], freeText: null }),
      method: "POST",
      url: "/api/v1/orca/answer",
      body: { questionId: "q1", selected: [0], freeText: null },
      expected: true,
    },
    { name: "orcaSendTodo", call: (api) => api.orcaSendTodo({ todoId: "t1" }), method: "POST", url: "/api/v1/orca/send-todo", body: { todoId: "t1" }, expected: true },
    { name: "orcaWatchChat", call: (api) => api.orcaWatchChat({ chatId: "c1" }), method: "POST", url: "/api/v1/orca/watch-chat", body: { chatId: "c1" }, expected: true },
    {
      name: "placeLookupPostal",
      call: (api) => api.placeLookupPostal({ postal: "1000001" }),
      method: "GET",
      url: "/api/v1/place/postal?postal=1000001",
      body: null,
      expected: PLACES,
    },
    { name: "ttsInstallStatus", call: (api) => api.ttsInstallStatus(), method: "GET", url: "/api/v1/tts/install", body: null, expected: TTS_STATUS },
    { name: "ttsInstallStart", call: (api) => api.ttsInstallStart(), method: "POST", url: "/api/v1/tts/install/start", body: null, expected: true },
    { name: "ttsInstallCancel", call: (api) => api.ttsInstallCancel(), method: "POST", url: "/api/v1/tts/install/cancel", body: null, expected: true },
    { name: "ttsInstallRemove", call: (api) => api.ttsInstallRemove(), method: "POST", url: "/api/v1/tts/install/remove", body: null, expected: true },
    { name: "modelList", call: (api) => api.modelList(), method: "GET", url: "/api/v1/models", body: null, expected: CATALOG },
  ];

  it.each(ROUTES)("$name は RELAY_ROUTES の経路を Bearer で呼び、中継の値を Result で返す", async ({ call, method, url, body, expected }) => {
    const { fake, api } = await start(ENDPOINT);

    const result = await call(api);

    expect(result).toEqual({ ok: true, value: expected });
    const request = fake.requests[0];
    expect(request).toMatchObject({ url: `${ENDPOINT.baseUrl}${url}`, method, authorization: `Bearer ${TOKEN}` });
    expect(request?.body === "" ? null : JSON.parse(request?.body ?? "")).toEqual(body);
  });

  it("fetchAsset は HTTP のキャッシュを使わない（cache: no-store）", async () => {
    const { fake, api } = await start(ENDPOINT);
    fake.respond.current = async () => new Response(new Uint8Array([1]), { status: 200 });

    await api.fetchAsset("/assets/background/room_bg.jpg");

    expect(fake.requests.at(-1)?.cache).toBe("no-store");
  });

  it("fetchAsset は接続先の baseUrl + path を Bearer で GET し、バイト列を Blob で返す", async () => {
    const bytes = new Uint8Array([137, 80, 78, 71]);
    const { fake, api } = await start(ENDPOINT);
    fake.respond.current = async () => new Response(bytes, { status: 200, headers: { "content-type": "image/png" } });

    const result = await api.fetchAsset("/assets/models/builtin/camerin/front.png");

    expect(result.ok).toBe(true);
    const blob = result.ok ? result.value : new Blob();
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
    expect(fake.requests.at(-1)).toMatchObject({
      url: `${ENDPOINT.baseUrl}/assets/models/builtin/camerin/front.png`,
      method: "GET",
      authorization: `Bearer ${TOKEN}`,
    });
  });
});

describe("tb-failures", () => {
  const FAILURES: readonly {
    readonly name: string;
    readonly respond: () => Promise<Response>;
    readonly code: string;
    readonly state: RelayConnectionState;
  }[] = [
    { name: "fetch が投げると relay-unreachable", respond: () => Promise.reject(new TypeError("fetch failed")), code: "relay-unreachable", state: "open" },
    {
      name: "401 なら relay-unauthorized で接続は unauthorized",
      respond: async () => new Response(null, { status: 401, headers: { "www-authenticate": "Bearer" } }),
      code: "relay-unauthorized",
      state: "unauthorized",
    },
    {
      name: "HTML の 200 なら relay-bad-response",
      respond: async () => new Response("<!doctype html><html><body>proxy</body></html>", { status: 200, headers: { "content-type": "text/html" } }),
      code: "relay-bad-response",
      state: "open",
    },
    {
      name: "形の合わない JSON なら relay-bad-response",
      respond: async () => Response.json({ ok: true, value: { marker: "store" } }),
      code: "relay-bad-response",
      state: "open",
    },
    {
      name: "500 の relay-internal は relay-bad-response",
      respond: async () => Response.json({ ok: false, code: "relay-internal" }, { status: 500 }),
      code: "relay-bad-response",
      state: "open",
    },
  ];

  it.each(FAILURES)("$name。例外を投げず、トークンを値と console に出さない", async ({ respond, code, state }) => {
    const logged = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
    const { fake, api, states } = await start(ENDPOINT);
    fake.sockets[0]?.receive(HELLO);
    fake.respond.current = respond;

    const result = await api.storeSnapshot();

    expect(result).toEqual({ ok: false, code });
    expect(states.at(-1)).toBe(state);
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(JSON.stringify(logged.map((spy) => spy.mock.calls))).not.toContain(TOKEN);
  });

  it("HTTP の 401 の後は、待っていた開き直しを取り消し、開き直さない", async () => {
    const { fake, clock, api, states } = await start(ENDPOINT);
    fake.sockets[0]?.receive(HELLO);
    fake.sockets[0]?.drop();
    await settle();
    expect(clock.pendingCount()).toBe(1);

    fake.respond.current = async () => new Response(null, { status: 401 });
    expect(await api.mcpInfo()).toEqual({ ok: false, code: "relay-unauthorized" });
    await clock.advance(RELAY_CLIENT.reconnectMaxMs);

    expect(states.at(-1)).toBe("unauthorized");
    expect(fake.openCalls.current).toBe(1);
  });
});

describe("tb-reconnect", () => {
  it("閉じるたびに storeSnapshot を呼び、1000・2000・4000・8000・16000・30000・30000 ms 後に開き直し、開いたら 1000 に戻る", async () => {
    const { fake, clock, states } = await start(ENDPOINT);
    fake.sockets[0]?.receive(HELLO);
    fake.socketOpens.current = false;
    fake.sockets[0]?.drop();
    await settle();
    for (const _ of [1, 2, 3, 4, 5, 6]) {
      await clock.advance(clock.delays.at(-1) ?? 0);
    }

    expect(clock.delays).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
    expect(fake.requests.map((request) => request.url)).toEqual(Array(7).fill(STORE_URL));
    expect(fake.openCalls.current).toBe(7);
    expect(states.at(-1)).toBe("reconnecting");

    fake.socketOpens.current = true;
    await clock.advance(RELAY_CLIENT.reconnectMaxMs);
    fake.sockets[1]?.receive(HELLO);
    expect(states.at(-1)).toBe("open");
    fake.sockets[1]?.drop();
    await settle();

    expect(clock.delays.at(-1)).toBe(RELAY_CLIENT.reconnectInitialMs);
    expect(states.at(-1)).toBe("reconnecting");
  });

  const UNAUTHORIZED_LOSSES: readonly { readonly name: string; readonly prepare: (fake: FakePlatform) => void; readonly lose: (fake: FakePlatform) => void }[] = [
    { name: "閉じた時", prepare: () => undefined, lose: (fake) => fake.sockets[0]?.drop() },
    {
      name: "開けなかった時",
      prepare: (fake) => {
        fake.socketOpens.current = false;
        fake.respond.current = async () => new Response(null, { status: 401 });
      },
      lose: () => undefined,
    },
  ];

  it.each(UNAUTHORIZED_LOSSES)("$name の storeSnapshot が 401 なら開き直さず unauthorized", async ({ prepare, lose }) => {
    const { fake, clock, states } = await start(ENDPOINT, prepare);
    fake.sockets[0]?.receive(HELLO);
    fake.respond.current = async () => new Response(null, { status: 401 });
    lose(fake);
    await settle();
    await clock.advance(RELAY_CLIENT.reconnectMaxMs * 2);

    expect(states.at(-1)).toBe("unauthorized");
    expect(clock.delays).toEqual([]);
    expect(fake.openCalls.current).toBe(1);
    expect(fake.requests.map((request) => request.url)).toEqual([STORE_URL]);
  });

  const PENDING_LOSSES: readonly {
    readonly name: string;
    readonly prepare: (fake: FakePlatform, deferred: Deferred) => void;
    readonly lose: (fake: FakePlatform, deferred: Deferred) => void;
  }[] = [
    {
      name: "閉じた時",
      prepare: () => undefined,
      lose: (fake, deferred) => {
        fake.sockets[0]?.receive(HELLO);
        fake.respond.current = () => deferred.promise;
        fake.sockets[0]?.drop();
      },
    },
    {
      name: "開けなかった時",
      prepare: (fake, deferred) => {
        fake.socketOpens.current = false;
        fake.respond.current = () => deferred.promise;
      },
      lose: () => undefined,
    },
  ];
  const SNAPSHOT_REPLIES: readonly { readonly reply: string; readonly respond: () => Response; readonly state: RelayConnectionState; readonly delays: readonly number[] }[] = [
    { reply: "401", respond: () => new Response(null, { status: 401 }), state: "unauthorized", delays: [] },
    { reply: "200", respond: () => Response.json({ ok: true, value: EMPTY_STORE }), state: "reconnecting", delays: [RELAY_CLIENT.reconnectInitialMs] },
  ];
  const LOSS_CASES = PENDING_LOSSES.flatMap((loss) => SNAPSHOT_REPLIES.map((reply) => ({ ...loss, ...reply })));

  it.each(LOSS_CASES)(
    "$name は storeSnapshot の返りを待たずに reconnecting にし、返りが $reply なら $state",
    async ({ prepare, lose, respond, state, delays }) => {
      const deferred = createDeferred();
      const { fake, clock, states } = await start(ENDPOINT, (fake) => prepare(fake, deferred));
      lose(fake, deferred);
      await settle();
      const whilePending = { state: states.at(-1), delays: [...clock.delays], requests: fake.requests.map((request) => request.url) };
      deferred.resolve(respond());
      await settle();

      expect(whilePending).toEqual({ state: "reconnecting", delays: [], requests: [STORE_URL] });
      expect({ state: states.at(-1), delays: clock.delays, opens: fake.openCalls.current }).toEqual({ state, delays, opens: 1 });
    },
  );

  it("unauthorized の後にソケットが閉じても reconnecting にせず、開き直さない", async () => {
    const { fake, clock, api, states } = await start(ENDPOINT);
    fake.sockets[0]?.receive(HELLO);
    fake.respond.current = async () => new Response(null, { status: 401 });
    await api.mcpInfo();
    fake.sockets[0]?.drop();
    await settle();
    await clock.advance(RELAY_CLIENT.reconnectMaxMs);

    expect(states).toEqual(["connecting", "open", "unauthorized"]);
    expect(fake.openCalls.current).toBe(1);
  });
});

describe("tb-events", () => {
  const SOCKET_URLS = [
    { baseUrl: "http://192.168.0.120:47821", url: "ws://192.168.0.120:47821/api/v1/events" },
    { baseUrl: "https://relay.example.com", url: "wss://relay.example.com/api/v1/events" },
  ];

  it.each(SOCKET_URLS)("$baseUrl は $url を [camerin.v1, camerin.token.<token>] で開く", async ({ baseUrl, url }) => {
    const { fake } = await start({ baseUrl, token: TOKEN });

    expect(fake.sockets.map((socket) => ({ url: socket.url, protocols: socket.protocols }))).toEqual([
      { url, protocols: ["camerin.v1", `camerin.token.${TOKEN}`] },
    ]);
  });

  it("登録の時にいまの状態を 1 回渡し、ソケットが開いても hello までは connecting、hello で保存データと接続の状態を置き換えて open", async () => {
    const { fake, api, states } = await start(ENDPOINT);
    const stores: StoreData[] = [];
    const links: OrcaLinkState[] = [];
    const statuses: TtsInstallStatus[] = [];
    api.onStoreChanged((store) => stores.push(store));
    api.onLinkChanged((link) => links.push(link));
    api.onTtsInstallChanged((status) => statuses.push(status));

    expect(fake.sockets).toHaveLength(1);
    expect(states).toEqual(["connecting"]);

    fake.sockets[0]?.receive(HELLO);

    expect(stores).toEqual([EMPTY_STORE]);
    expect(links).toEqual(["connected"]);
    expect(statuses).toEqual([TTS_STATUS]);
    expect(states).toEqual(["connecting", "open"]);
    const late: RelayConnectionState[] = [];
    api.onConnectionChanged((state) => late.push(state));
    expect(late).toEqual(["open"]);
  });

  const SPEECH: readonly { readonly name: string; readonly meta: SpeechMeta; readonly expected: SpeechPayload; readonly audioRequests: readonly string[] }[] = [
    { name: "audioPath の WAV を取って渡す", meta: META, expected: SPOKEN, audioRequests: [`${ENDPOINT.baseUrl}/api/v1/speech/audio/u%2F1`] },
    {
      name: "WAV が取れなければ wav null・voiceStatus unavailable",
      meta: { ...META, utteranceId: "gone", audioPath: "/api/v1/speech/audio/gone" },
      expected: { ...SPOKEN, utteranceId: "gone", wav: null, voiceStatus: "unavailable" },
      audioRequests: [`${ENDPOINT.baseUrl}/api/v1/speech/audio/gone`],
    },
    {
      name: "audioPath が null なら取りに行かず wav null",
      meta: { ...META, voiceStatus: "muted", audioPath: null },
      expected: { ...SPOKEN, voiceStatus: "muted", wav: null },
      audioRequests: [],
    },
  ];

  it.each(SPEECH)("speech: $name", async ({ meta, expected, audioRequests }) => {
    const { fake, api } = await start(ENDPOINT);
    const pushed: SpeechPayload[] = [];
    api.onSpeechPush((payload) => pushed.push(payload));
    fake.sockets[0]?.receive(HELLO);

    fake.sockets[0]?.receive({ type: "speech", speech: meta });
    await settle();

    expect(pushed[0]?.wav).toEqual(expected.wav);
    expect(pushed).toEqual([expected]);
    expect(fake.requests.map((request) => request.url)).toEqual(audioRequests);
    expect(fake.requests.map((request) => request.authorization)).toEqual(audioRequests.map(() => `Bearer ${TOKEN}`));
  });

  const DISPATCH: readonly { readonly name: string; readonly event: object; readonly listen: (api: RoomApi, sink: unknown[]) => void; readonly expected: unknown }[] = [
    { name: "store-changed は onStoreChanged", event: { type: "store-changed", store: NEXT_STORE }, listen: (api, sink) => api.onStoreChanged((v) => sink.push(v)), expected: NEXT_STORE },
    { name: "link-changed は onLinkChanged", event: { type: "link-changed", link: "disconnected" }, listen: (api, sink) => api.onLinkChanged((v) => sink.push(v)), expected: "disconnected" },
    {
      name: "tts-install-changed は onTtsInstallChanged",
      event: { type: "tts-install-changed", tts: { ...TTS_STATUS, phase: "verifying" } },
      listen: (api, sink) => void api.onTtsInstallChanged((v) => sink.push(v)),
      expected: { ...TTS_STATUS, phase: "verifying" },
    },
    { name: "attention は onAttention", event: { type: "attention", attention: NOTICE }, listen: (api, sink) => api.onAttention((v) => sink.push(v)), expected: NOTICE },
  ];

  it.each(DISPATCH)("$name に渡す", async ({ event, listen, expected }) => {
    const { fake, api } = await start(ENDPOINT);
    const sink: unknown[] = [];
    fake.sockets[0]?.receive(HELLO);
    listen(api, sink);

    fake.sockets[0]?.receive(event);

    expect(sink).toEqual([expected]);
  });

  it("onTtsInstallChanged の戻り値で購読をやめる", async () => {
    const { fake, api } = await start(ENDPOINT);
    const statuses: TtsInstallStatus[] = [];
    const stop = api.onTtsInstallChanged((status) => statuses.push(status));
    stop();

    fake.sockets[0]?.receive(HELLO);

    expect(statuses).toEqual([]);
  });

  it("JSON として読めないか形の合わないメッセージは捨てる", async () => {
    const { fake, api, states } = await start(ENDPOINT);
    const received: unknown[] = [];
    api.onStoreChanged((store) => received.push(store));
    api.onLinkChanged((link) => received.push(link));
    api.onSpeechPush((payload) => received.push(payload));
    api.onAttention((notice) => received.push(notice));
    const socket = fake.sockets[0];

    socket?.receiveText("not json");
    socket?.receive({ type: "unknown" });
    socket?.receive({ type: "speech" });
    socket?.receive({ type: "store-changed", store: { marker: "store" } });
    socket?.receive({ type: "hello", store: EMPTY_STORE, link: "weird", tts: TTS_STATUS });
    socket?.receive({ type: "attention", attention: { kind: "other", title: "x", body: null } });
    await settle();

    expect(received).toEqual([]);
    expect(states).toEqual(["connecting"]);
    expect(fake.requests).toEqual([]);
  });

  it("sendPresence は open の間だけ送り、開き直したら最後の在席を送り直す", async () => {
    const { fake, clock, api } = await start(ENDPOINT);
    const presence = (mode: string) => JSON.stringify({ type: "presence", mode });
    api.sendPresence("auto");
    expect(fake.sockets[0]?.sent).toEqual([]);

    fake.sockets[0]?.receive(HELLO);
    api.sendPresence("manual");
    fake.sockets[0]?.drop();
    await settle();
    api.sendPresence("hidden");
    await clock.advance(RELAY_CLIENT.reconnectInitialMs);
    expect(fake.sockets[1]?.sent).toEqual([]);
    fake.sockets[1]?.receive(HELLO);

    expect(fake.sockets[0]?.sent).toEqual([presence("auto"), presence("manual")]);
    expect(fake.sockets[1]?.sent).toEqual([presence("hidden")]);
  });

  it("sendWatch は open の間だけ { type: watch, chatId } を WebSocket で送り、hello を受けるたびに最後の watch を送り直す。送っていなければ送らない。HTTP は使わない", async () => {
    const watch = (chatId: string | null) => JSON.stringify({ type: "watch", chatId });
    const untouched = await start(ENDPOINT);
    untouched.fake.sockets[0]?.receive(HELLO);
    untouched.fake.sockets[0]?.drop();
    await settle();
    await untouched.clock.advance(RELAY_CLIENT.reconnectInitialMs);
    untouched.fake.sockets[1]?.receive(HELLO);
    await settle();

    const { fake, clock, api } = await start(ENDPOINT);
    api.sendWatch("c0");
    const beforeOpen = [...(fake.sockets[0]?.sent ?? [])];
    fake.sockets[0]?.receive(HELLO);
    api.sendWatch("c1");
    api.sendWatch("c2");
    fake.sockets[0]?.drop();
    await settle();
    api.sendWatch("c3");
    await clock.advance(RELAY_CLIENT.reconnectInitialMs);
    const beforeHello = [...(fake.sockets[1]?.sent ?? [])];
    fake.sockets[1]?.receive(HELLO);
    api.sendWatch(null);
    fake.sockets[1]?.drop();
    await settle();
    await clock.advance(RELAY_CLIENT.reconnectInitialMs);
    fake.sockets[2]?.receive(HELLO);
    await settle();

    expect({
      untouched: untouched.fake.sockets.map((socket) => socket.sent),
      beforeOpen,
      beforeHello,
      sent: fake.sockets.map((socket) => socket.sent),
      http: fake.requests.filter((request) => request.url.includes("/orca/")).length,
    }).toEqual({
      untouched: [[], []],
      beforeOpen: [],
      beforeHello: [],
      sent: [[watch("c0"), watch("c1"), watch("c2")], [watch("c3"), watch(null)], [watch(null)]],
      http: 0,
    });
  });

  it("開き直して hello を受けると、最後に頼んだ watch-chat を送り直す。頼んでいなければ送らない", async () => {
    const watches = (fake: FakePlatform) => fake.requests.filter((request) => request.url.endsWith("/api/v1/orca/watch-chat")).map((request) => request.body);
    const untouched = await start(ENDPOINT);
    untouched.fake.sockets[0]?.receive(HELLO);
    untouched.fake.sockets[0]?.drop();
    await settle();
    await untouched.clock.advance(RELAY_CLIENT.reconnectInitialMs);
    untouched.fake.sockets[1]?.receive(HELLO);
    await settle();

    const { fake, clock, api } = await start(ENDPOINT);
    fake.sockets[0]?.receive(HELLO);
    await api.orcaWatchChat({ chatId: "c1" });
    await api.orcaWatchChat({ chatId: "c2" });
    fake.sockets[0]?.drop();
    await settle();
    await clock.advance(RELAY_CLIENT.reconnectInitialMs);
    const beforeHello = watches(fake).length;
    fake.sockets[1]?.receive(HELLO);
    await settle();
    const afterReconnect = watches(fake);
    await api.orcaWatchChat({ chatId: null });
    fake.sockets[1]?.drop();
    await settle();
    await clock.advance(RELAY_CLIENT.reconnectInitialMs);
    fake.sockets[2]?.receive(HELLO);
    await settle();

    const [c1, c2, none] = [{ chatId: "c1" }, { chatId: "c2" }, { chatId: null }].map((body) => JSON.stringify(body));
    expect({ untouched: watches(untouched.fake), beforeHello, afterReconnect, all: watches(fake) }).toEqual({
      untouched: [],
      beforeHello: 2,
      afterReconnect: [c1, c2, c2],
      all: [c1, c2, c2, none, none],
    });
  });
});

describe("tb-reconnect-endpoint", () => {
  it("relayEndpoint が null の間は relay-unreachable でソケットを開かず not-configured", async () => {
    const { fake, api, states } = await start(null);

    expect(await api.storeSnapshot()).toEqual({ ok: false, code: "relay-unreachable" });
    expect(fake.openCalls.current).toBe(0);
    expect(fake.requests).toEqual([]);
    expect(states).toEqual(["not-configured"]);
  });

  it("接続先の読み出しが返らない間も createRelayClient は返り、登録で connecting を 1 回受ける。その間の api は relay-unreachable で要求を出さず、unauthorized にも開き直しの予約にもならない。読み出しが返るとソケットを開き、hello で open", async () => {
    const { fake, clock, created, states } = await startHeld();
    expect(created).not.toBeNull();

    const during = await created?.api.storeSnapshot();
    await clock.advance(RELAY_CLIENT.reconnectMaxMs);
    const whileReading = { during, states: [...states], requests: fake.requests.length, opens: fake.openCalls.current, delays: [...clock.delays] };
    fake.heldEndpoints[0]?.();
    await settle();
    fake.sockets[0]?.receive(HELLO);

    expect(whileReading).toEqual({ during: { ok: false, code: "relay-unreachable" }, states: ["connecting"], requests: 0, opens: 0, delays: [] });
    expect(fake.sockets.map((socket) => socket.url)).toEqual(["ws://127.0.0.1:47821/api/v1/events"]);
    expect(states).toEqual(["connecting", "open"]);
  });

  it("作成の時に始めた接続先の読み出しが reconnect の後に返っても捨て、新しい接続先を使う", async () => {
    const { fake, created, states } = await startHeld();
    expect(created).not.toBeNull();

    fake.endpoint.current = NEW_ENDPOINT;
    const current = created?.reconnect();
    fake.heldEndpoints[1]?.();
    await current;
    await settle();
    fake.heldEndpoints[0]?.();
    await settle();
    fake.sockets[0]?.receive(HELLO);
    await created?.api.storeSnapshot();

    expect(fake.sockets.map((socket) => socket.url)).toEqual(["ws://192.168.0.120:47821/api/v1/events"]);
    expect(fake.requests.map((request) => request.url)).toEqual(["http://192.168.0.120:47821/api/v1/store"]);
    expect(states.at(-1)).toBe("open");
  });

  it("reconnect で接続先を読み出している間の api は relay-unreachable で、前の接続先へ要求を出さず、unauthorized にしない", async () => {
    const { fake, client, api, states } = await start(ENDPOINT);
    fake.sockets[0]?.receive(HELLO);
    fake.holdEndpoint.current = true;
    fake.respond.current = async () => new Response(null, { status: 401 });

    const reconnecting = client.reconnect();
    const during = await api.storeSnapshot();
    const whileReading = { during, requests: fake.requests.length, state: states.at(-1) };
    fake.respond.current = async (request) => relayApp().request(request);
    fake.heldEndpoints[0]?.();
    await reconnecting;
    await settle();
    fake.sockets[1]?.receive(HELLO);

    expect(whileReading).toEqual({ during: { ok: false, code: "relay-unreachable" }, requests: 0, state: "connecting" });
    expect(states).not.toContain("unauthorized");
    expect(states.at(-1)).toBe("open");
  });

  it("reconnect は接続先を読み直し、古いソケットを閉じ、以後の api を新しい baseUrl とトークンで呼び、閉じたソケットの知らせを捨てる", async () => {
    const { fake, clock, client, api, states } = await start(ENDPOINT);
    const pushed: SpeechPayload[] = [];
    const stores: StoreData[] = [];
    api.onSpeechPush((payload) => pushed.push(payload));
    fake.sockets[0]?.receive(HELLO);
    fake.endpoint.current = NEW_ENDPOINT;

    await client.reconnect();
    await settle();
    fake.sockets[1]?.receive(HELLO);
    await api.storeSnapshot();
    await clock.advance(RELAY_CLIENT.reconnectMaxMs);
    api.onStoreChanged((store) => stores.push(store));
    fake.sockets[0]?.receive({ type: "speech", speech: { ...META, audioPath: null } });
    fake.sockets[0]?.receive({ type: "store-changed", store: NEXT_STORE });
    await settle();

    expect(fake.requests.at(-1)?.url).toBe("http://192.168.0.120:47821/api/v1/store");
    expect(fake.requests.map((request) => request.url)).toEqual(["http://192.168.0.120:47821/api/v1/store"]);
    expect(fake.requests.at(-1)?.authorization).toBe(`Bearer ${NEW_TOKEN}`);
    expect(stores).toEqual([]);
    expect(fake.sockets[0]?.closed.current).toBe(true);
    expect(fake.sockets[1]?.url).toBe("ws://192.168.0.120:47821/api/v1/events");
    expect(fake.sockets[1]?.protocols).toEqual(["camerin.v1", `camerin.token.${NEW_TOKEN}`]);
    expect(fake.openCalls.current).toBe(2);
    expect(states.at(-1)).toBe("open");
    expect(pushed).toEqual([]);
  });

  it("reconnect は待っていた開き直しを取り消す", async () => {
    const { fake, clock, client } = await start(ENDPOINT);
    fake.sockets[0]?.receive(HELLO);
    fake.sockets[0]?.drop();
    await settle();
    expect(clock.pendingCount()).toBe(1);

    await client.reconnect();
    await settle();
    fake.sockets[1]?.receive(HELLO);
    await clock.advance(RELAY_CLIENT.reconnectMaxMs);

    expect(clock.pendingCount()).toBe(0);
    expect(fake.openCalls.current).toBe(2);
  });

  it("reconnect で接続先が null になったら、ソケットを閉じて not-configured にし、api は relay-unreachable", async () => {
    const { fake, client, api, states } = await start(ENDPOINT);
    fake.sockets[0]?.receive(HELLO);
    fake.endpoint.current = null;

    await client.reconnect();
    await settle();

    expect(fake.sockets[0]?.closed.current).toBe(true);
    expect(states.at(-1)).toBe("not-configured");
    expect(await api.storeSnapshot()).toEqual({ ok: false, code: "relay-unreachable" });
    expect(fake.openCalls.current).toBe(1);
  });

  it("reconnect の前に始めた接続先の読み出しが後から返っても捨て、新しい接続先を使う", async () => {
    const { fake, client, api, states } = await start(ENDPOINT);
    fake.sockets[0]?.receive(HELLO);
    fake.holdEndpoint.current = true;

    const stale = client.reconnect();
    fake.endpoint.current = NEW_ENDPOINT;
    const current = client.reconnect();
    fake.heldEndpoints[1]?.();
    await current;
    await settle();
    fake.heldEndpoints[0]?.();
    await stale;
    await settle();
    fake.sockets[1]?.receive(HELLO);
    await api.storeSnapshot();

    expect(fake.sockets.map((socket) => socket.url)).toEqual([
      "ws://127.0.0.1:47821/api/v1/events",
      "ws://192.168.0.120:47821/api/v1/events",
    ]);
    expect(fake.requests.at(-1)?.url).toBe("http://192.168.0.120:47821/api/v1/store");
    expect(states.at(-1)).toBe("open");
  });

  it("reconnect の前に開き始めたソケットが後から開いたら閉じ、その知らせを捨てる", async () => {
    const { fake, clock, client, api, states } = await start(ENDPOINT, (fake) => {
      fake.holdSocket.current = true;
    });
    const stores: StoreData[] = [];
    api.onStoreChanged((store) => stores.push(store));
    fake.holdSocket.current = false;

    await client.reconnect();
    await settle();
    fake.sockets[0]?.receive(HELLO);
    fake.heldSockets[0]?.();
    await settle();
    fake.sockets[1]?.receive({ type: "store-changed", store: NEXT_STORE });
    await clock.advance(RELAY_CLIENT.reconnectMaxMs);

    expect(fake.sockets.map((socket) => socket.closed.current)).toEqual([false, true]);
    expect(stores).toEqual([EMPTY_STORE]);
    expect(fake.requests).toEqual([]);
    expect(fake.openCalls.current).toBe(2);
    expect(states.at(-1)).toBe("open");
  });

  const STALE_SNAPSHOTS: readonly { readonly name: string; readonly settleWith: (deferred: Deferred) => void }[] = [
    { name: "relay-unreachable", settleWith: (deferred) => deferred.reject(new TypeError("fetch failed")) },
    { name: "relay-unauthorized", settleWith: (deferred) => deferred.resolve(new Response(null, { status: 401 })) },
  ];

  it.each(STALE_SNAPSHOTS)(
    "開けなかった後の storeSnapshot を保留にしたまま reconnect し、新しいソケットが open の後に保留が $name で返っても open のまま開き直さない",
    async ({ settleWith }) => {
      const deferred = createDeferred();
      const { fake, clock, client, states } = await start(ENDPOINT, (fake) => {
        fake.socketOpens.current = false;
        fake.respond.current = () => deferred.promise;
      });
      expect(fake.requests.map((request) => request.url)).toEqual([STORE_URL]);

      fake.socketOpens.current = true;
      fake.respond.current = async (request) => relayApp().request(request);
      await client.reconnect();
      await settle();
      fake.sockets[0]?.receive(HELLO);
      settleWith(deferred);
      await settle();
      await clock.advance(RELAY_CLIENT.reconnectMaxMs);

      expect(states.at(-1)).toBe("open");
      expect(states).not.toContain("unauthorized");
      expect(fake.openCalls.current).toBe(2);
      expect(clock.delays).toEqual([]);
    },
  );
});

type Deferred = {
  readonly promise: Promise<Response>;
  readonly resolve: (response: Response) => void;
  readonly reject: (reason: Error) => void;
};

const createDeferred = (): Deferred => {
  const handlers: { resolve: (response: Response) => void; reject: (reason: Error) => void } = {
    resolve: () => undefined,
    reject: () => undefined,
  };
  const promise = new Promise<Response>((resolve, reject) => {
    handlers.resolve = resolve;
    handlers.reject = reject;
  });
  return { promise, resolve: (response) => handlers.resolve(response), reject: (reason) => handlers.reject(reason) };
};
