import { describe, expect, it } from "vitest";
import { RELAY, RELAY_ROUTES } from "../../src/contract/types";
import type {
  LogFields,
  Logger,
  McpInfo,
  ModelCatalog,
  SpeechMeta,
  SpeechPayload,
  StoreData,
  TtsInstallStatus,
} from "../../src/contract/types";
import { createApiRoutes } from "../../src/main/http/api-routes";
import type { RelayApiDeps } from "../../src/main/http/api-routes";

const BASE = "http://localhost:47821";
const STORE = { marker: "store" } as unknown as StoreData;
const NEXT_STORE = { marker: "next-store" } as unknown as StoreData;
const MCP_INFO = { state: "running", url: "http://x/mcp", token: "t" } as unknown as McpInfo;
const CATALOG = { entries: [], userDir: "/models" } as unknown as ModelCatalog;
const TTS_STATUS = { phase: "absent" } as unknown as TtsInstallStatus;
const BOOT = { presence: { mode: "manual" }, link: "connected" } as const;
const WAV = new Uint8Array([82, 73, 70, 70, 1, 2, 3]);
const PAYLOAD = {
  utteranceId: "u/1",
  text: "こんにちは",
  expression: "neutral",
  origin: "greeting",
  wav: WAV,
  timeline: null,
  voiceStatus: "ready",
} as unknown as SpeechPayload;
const META = { utteranceId: "u/1", text: "こんにちは", audioPath: "/api/v1/speech/audio/u%2F1" } as unknown as SpeechMeta;

type Call = readonly [string, unknown];
type LogRecord = { readonly level: "info" | "error"; readonly event: string; readonly fields: LogFields };

const makeLogger = (): { readonly logger: Logger; readonly logged: LogRecord[] } => {
  const logged: LogRecord[] = [];
  return {
    logged,
    logger: {
      info: (event, fields) => {
        logged.push({ level: "info", event, fields });
      },
      error: (event, fields) => {
        logged.push({ level: "error", event, fields });
      },
    },
  };
};

const makeDeps = (calls: Call[], overrides: Partial<RelayApiDeps> = {}): RelayApiDeps => {
  const record = <T>(name: string, arg: unknown, value: T): T => {
    calls.push([name, arg]);
    return value;
  };
  return {
    store: {
      snapshot: () => record("storeSnapshot", undefined, STORE),
      mutate: async (mutation) => record("storeMutate", mutation, { ok: true, value: NEXT_STORE }),
    },
    speech: { request: async (trigger) => record("speechRequest", trigger, PAYLOAD) },
    weather: { get: async (refresh) => record("weatherGet", refresh, { ok: false, code: "feed-network" }) },
    news: { fetch: async () => record("newsRaw", undefined, { ok: true, value: [] }) },
    mcpInfo: async () => record("mcpInfo", undefined, MCP_INFO),
    mcpRegenerate: async () => record("mcpRegenerateToken", undefined, MCP_INFO),
    orcaSend: {
      sendChat: async (request) => record("orcaSendChat", request, { ok: true, value: true }),
      answer: async (request) => record("orcaAnswer", request, { ok: true, value: true }),
      sendTodo: async (request) => record("orcaSendTodo", request, { ok: true, value: true }),
    },
    orcaWatch: (chatId) => record("orcaWatchChat", chatId, undefined),
    postal: { lookup: async (postal) => record("placeLookupPostal", postal, { ok: true, value: [] }) },
    ttsInstall: {
      status: async () => record("ttsInstallStatus", undefined, TTS_STATUS),
      start: async () => record("ttsInstallStart", undefined, { ok: true, value: true }),
      cancel: () => record("ttsInstallCancel", undefined, undefined),
      remove: async () => record("ttsInstallRemove", undefined, { ok: true, value: true }),
    },
    models: { list: async () => record("modelList", undefined, CATALOG) },
    clientReady: () => record("clientReady", undefined, BOOT),
    audio: {
      toMeta: (payload) => record("audioToMeta", payload.utteranceId, META),
      get: (id) => record("audioGet", id, WAV),
    },
    logger: { info: () => undefined, error: () => undefined },
    ...overrides,
  };
};

const post = (app: ReturnType<typeof createApiRoutes>, path: string, body: unknown) =>
  app.request(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const MUTATION = { op: "todo.add", title: "牛乳", memo: "" };

describe("relay api: store mutate", () => {
  it("tr-rpc-mutate: 正しい StoreMutation で mutate を 1 回呼び、200 と Result を返す", async () => {
    const calls: Call[] = [];
    const app = createApiRoutes(makeDeps(calls));
    const res = await post(app, RELAY_ROUTES.storeMutate.path, MUTATION);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.json()).toEqual({ ok: true, value: NEXT_STORE });
    expect(calls).toEqual([["storeMutate", MUTATION]]);
  });
});

const ROUTE_CASES: readonly {
  readonly name: keyof typeof RELAY_ROUTES;
  readonly body?: unknown;
  readonly query?: string;
  readonly expected: readonly Call[];
}[] = [
  { name: "storeSnapshot", expected: [["storeSnapshot", undefined]] },
  { name: "storeMutate", body: MUTATION, expected: [["storeMutate", MUTATION]] },
  {
    name: "speechRequest",
    body: { kind: "tap" },
    expected: [
      ["speechRequest", { kind: "tap" }],
      ["audioToMeta", "u/1"],
    ],
  },
  { name: "weatherGet", query: "refresh=1", expected: [["weatherGet", true]] },
  { name: "newsRaw", expected: [["newsRaw", undefined]] },
  { name: "mcpInfo", expected: [["mcpInfo", undefined]] },
  { name: "mcpRegenerateToken", body: {}, expected: [["mcpRegenerateToken", undefined]] },
  { name: "clientReady", body: {}, expected: [["clientReady", undefined]] },
  {
    name: "orcaSendChat",
    body: { chatId: "c1", text: "hi" },
    expected: [["orcaSendChat", { chatId: "c1", text: "hi" }]],
  },
  {
    name: "orcaAnswer",
    body: { questionId: "q1", selected: [0], freeText: null },
    expected: [["orcaAnswer", { questionId: "q1", selected: [0], freeText: null }]],
  },
  { name: "orcaSendTodo", body: { todoId: "t1" }, expected: [["orcaSendTodo", { todoId: "t1" }]] },
  { name: "orcaWatchChat", body: { chatId: "c1" }, expected: [["orcaWatchChat", "c1"]] },
  { name: "placeLookupPostal", query: "postal=1000001", expected: [["placeLookupPostal", "1000001"]] },
  { name: "ttsInstallStatus", expected: [["ttsInstallStatus", undefined]] },
  { name: "ttsInstallStart", body: {}, expected: [["ttsInstallStart", undefined]] },
  { name: "ttsInstallCancel", body: {}, expected: [["ttsInstallCancel", undefined]] },
  { name: "ttsInstallRemove", body: {}, expected: [["ttsInstallRemove", undefined]] },
  { name: "modelList", expected: [["modelList", undefined]] },
];

describe("relay api: routes", () => {
  it("tr-rpc-routes: 試す経路が RELAY_ROUTES の speechAudio 以外の全経路と一致する", () => {
    const expectedNames = Object.keys(RELAY_ROUTES).filter((name) => name !== "speechAudio");
    expect(ROUTE_CASES.map((c) => c.name)).toEqual(expectedNames);
  });

  it.each(ROUTE_CASES)("tr-rpc-routes: $name は対応する service を呼ぶ", async ({ name, body, query, expected }) => {
    const calls: Call[] = [];
    const app = createApiRoutes(makeDeps(calls));
    const route = RELAY_ROUTES[name];
    const path = query === undefined ? route.path : `${route.path}?${query}`;
    const res = route.method === "GET" ? await app.request(`${BASE}${path}`) : await post(app, path, body);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(calls).toEqual(expected);
  });

  it("tr-rpc-routes: weatherGet は refresh=1 でなければ false を渡す", async () => {
    const calls: Call[] = [];
    const app = createApiRoutes(makeDeps(calls));
    await app.request(`${BASE}${RELAY_ROUTES.weatherGet.path}`);
    expect(calls).toEqual([["weatherGet", false]]);
  });

  it("tr-rpc-routes: clientReady は presence を除いた link だけを返す", async () => {
    const app = createApiRoutes(makeDeps([]));
    const res = await post(app, RELAY_ROUTES.clientReady.path, {});
    expect(await res.json()).toEqual({ ok: true, value: { link: "connected" } });
  });
});

describe("relay api: invalid payload", () => {
  const INVALID: readonly { readonly name: keyof typeof RELAY_ROUTES; readonly body?: unknown; readonly query?: string }[] = [
    { name: "storeMutate", body: { title: "kind も op も無い" } },
    { name: "storeMutate", body: "{not json" },
    { name: "speechRequest", body: { kind: "unknown-kind" } },
    { name: "orcaAnswer", body: { questionId: "q1", selected: "0", freeText: null } },
    { name: "orcaSendChat", body: { chatId: "c1" } },
    { name: "orcaWatchChat", body: { chatId: 1 } },
    { name: "placeLookupPostal" },
  ];

  it.each(INVALID)("tr-rpc-invalid: $name の不正な入力は 400 で service を呼ばない", async ({ name, body, query }) => {
    const calls: Call[] = [];
    const app = createApiRoutes(makeDeps(calls));
    const route = RELAY_ROUTES[name];
    const path = query === undefined ? route.path : `${route.path}?${query}`;
    const res = route.method === "GET" ? await app.request(`${BASE}${path}`) : await post(app, path, body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ ok: false, code: "relay-invalid-payload" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(calls).toEqual([]);
  });
});

describe("relay api: failure", () => {
  it("tr-rpc-failure: service の失敗 Result は 200 でそのまま返す", async () => {
    const app = createApiRoutes(
      makeDeps([], { store: { snapshot: () => STORE, mutate: async () => ({ ok: false, code: "store-not-found" }) } }),
    );
    const res = await post(app, RELAY_ROUTES.storeMutate.path, MUTATION);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: false, code: "store-not-found" });
  });

  it("tr-rpc-failure: service が投げると 500 と relay-internal だけを返し、文言を含めない", async () => {
    const app = createApiRoutes(
      makeDeps([], {
        store: {
          snapshot: () => STORE,
          mutate: async () => {
            throw new Error("secret-detail");
          },
        },
      }),
    );
    const res = await post(app, RELAY_ROUTES.storeMutate.path, MUTATION);
    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    expect(text).not.toContain("secret-detail");
    expect(JSON.parse(text)).toEqual({ ok: false, code: "relay-internal" });
  });

  it("tr-rpc-failure: service が投げると、経路の path だけを logger の error に relay-route-failed で書き、文言と本文を書かない", async () => {
    const { logger, logged } = makeLogger();
    const app = createApiRoutes(
      makeDeps([], {
        logger,
        store: {
          snapshot: () => STORE,
          mutate: async () => {
            throw new Error("secret-detail");
          },
        },
      }),
    );

    const res = await post(app, RELAY_ROUTES.storeMutate.path, MUTATION);
    const serialized = JSON.stringify(logged);

    expect(res.status).toBe(500);
    expect(logged).toEqual([{ level: "error", event: "relay-route-failed", fields: { route: RELAY_ROUTES.storeMutate.path } }]);
    expect(["secret-detail", MUTATION.title].filter((secret) => serialized.includes(secret))).toEqual([]);
  });
});

describe("relay api: body limit", () => {
  const bodyOfBytes = (size: number): string => {
    const head = '{"op":"todo.add","title":"';
    const tail = '","memo":""}';
    return `${head}${"a".repeat(size - head.length - tail.length)}${tail}`;
  };

  it("tr-rpc-body-limit: 上限ちょうどは 413 にならない", async () => {
    const calls: Call[] = [];
    const app = createApiRoutes(makeDeps(calls));
    const res = await post(app, RELAY_ROUTES.storeMutate.path, bodyOfBytes(RELAY.maxApiBodyBytes));
    expect(res.status).not.toBe(413);
  });

  it("tr-rpc-body-limit: 上限を 1 バイト超えると 413 で service を呼ばない", async () => {
    const calls: Call[] = [];
    const app = createApiRoutes(makeDeps(calls));
    const over = await post(app, RELAY_ROUTES.storeMutate.path, bodyOfBytes(RELAY.maxApiBodyBytes + 1));
    expect(over.status).toBe(413);
    expect(over.headers.get("cache-control")).toBe("no-store");
    expect(calls).toEqual([]);
  });
});

describe("relay api: speech audio", () => {
  it("tr-speech-audio: speechRequest は wav の無い SpeechMeta を返し、audioPath で WAV を取れる", async () => {
    const calls: Call[] = [];
    const app = createApiRoutes(makeDeps(calls));
    const res = await post(app, RELAY_ROUTES.speechRequest.path, { kind: "tap" });
    const json = await res.json();
    expect(json).toEqual({ ok: true, value: META });
    expect(JSON.stringify(json)).not.toContain('"wav"');

    const audio = await app.request(`${BASE}${META.audioPath}`);
    expect(audio.status).toBe(200);
    expect(audio.headers.get("content-type")).toBe("audio/wav");
    expect(audio.headers.get("cache-control")).toBe("no-store");
    expect(audio.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await audio.arrayBuffer())).toEqual(WAV);
    expect(calls.at(-1)).toEqual(["audioGet", "u/1"]);
  });

  it("tr-speech-audio: get が null なら 404", async () => {
    const app = createApiRoutes(makeDeps([], { audio: { toMeta: () => META, get: () => null } }));
    const res = await app.request(`${BASE}${RELAY.apiPrefix}/speech/audio/gone`);
    expect(res.status).toBe(404);
  });
});
