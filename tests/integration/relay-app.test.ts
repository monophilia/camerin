import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import type { IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import { Hono } from "hono";
import { describe, expect, it, onTestFinished } from "vitest";
import { MCP, MODEL_CATALOG, RELAY, RELAY_ROUTES } from "../../src/contract/types";
import type { LogFields, Logger } from "../../src/contract/types";
import { createAssetFiles } from "../../src/main/adapters/asset-files";
import { createFileStore } from "../../src/main/adapters/file-store";
import { createMcpHandler } from "../../src/main/adapters/mcp-server";
import { secretEquals, tokenMatches } from "../../src/main/adapters/mcp-token";
import type { RelayApiDeps } from "../../src/main/http/api-routes";
import { createRelayApp } from "../../src/main/http/relay-app";
import { createClientHub } from "../../src/main/services/client-hub";
import { createStoreService } from "../../src/main/services/store-service";

const HOST = "127.0.0.1:47821";
const CLIENT_TOKEN = "C".repeat(43);
const MCP_TOKEN = "M".repeat(43);
const MODEL_NAME = "mini";
const SILENT: Logger = { info: () => undefined, error: () => undefined };

const buildApp = async () => {
  const root = await mkdtemp(join(tmpdir(), "relay-app-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, "index.html"), "<!doctype html>");
  const files = createAssetFiles({ assetRoot: root, dataDir: root, webRoot: null }, RELAY.maxAssetBytes);
  const { upgradeWebSocket } = createNodeWebSocket({ app: new Hono() });
  return createRelayApp({
    auth: {
      allowedHosts: [HOST],
      clientToken: () => CLIENT_TOKEN,
      mcpToken: () => "M".repeat(43),
      tokenMatches,
      secretEquals,
      logger: SILENT,
    },
    api: {} as RelayApiDeps,
    events: { upgradeWebSocket, hub: createClientHub(), hello: () => ({ type: "link-changed", link: "disconnected" }), newId: () => "id" },
    assets: { model: files.model, background: files.background },
    mcp: { enabled: () => false, handler: async () => new Response(null, { status: 500 }) },
    web: null,
  });
};

describe("createRelayApp", () => {
  it.each(["/", "/index.html"])("tr-webroot-csp: webRoot が null なら GET %s は 404 で、認証の無いファイルを配らない", async (path) => {
    const app = await buildApp();

    const res = await app.request(`http://${HOST}${path}`, { headers: { host: HOST } });

    expect(res.status).toBe(404);
  });
});

type Reply = { readonly status: number; readonly protocol: string | null };
type Headers = Readonly<Record<string, string>>;

const unused = (): never => {
  throw new Error("unused");
};

const storeOnlyApi = (store: RelayApiDeps["store"]): RelayApiDeps => ({
  store,
  speech: { request: unused },
  weather: { get: unused },
  news: { fetch: unused },
  mcpInfo: unused,
  mcpRegenerate: unused,
  orcaSend: { sendChat: unused, answer: unused, sendTodo: unused },
  orcaWatch: unused,
  postal: { lookup: unused },
  ttsInstall: { status: unused, start: unused, cancel: unused, remove: unused },
  models: { list: unused },
  clientReady: unused,
  audio: { toMeta: unused, get: unused },
  logger: SILENT,
});

const startRelayServer = async (): Promise<number> => {
  const base = await mkdtemp(join(tmpdir(), "relay-app-guards-"));
  onTestFinished(() => rm(base, { recursive: true, force: true }));
  const assetRoot = join(base, "assets");
  const dataDir = join(base, "data");
  const modelDir = join(assetRoot, MODEL_CATALOG.builtinDir, MODEL_NAME);
  await Promise.all([mkdir(modelDir, { recursive: true }), mkdir(dataDir, { recursive: true })]);
  await writeFile(join(modelDir, "model.json"), "{}");
  const files = createAssetFiles({ assetRoot, dataDir, webRoot: null }, RELAY.maxAssetBytes);
  const fileStore = createFileStore(dataDir);
  const store = createStoreService({
    read: fileStore.read,
    write: fileStore.write,
    validate: () => true,
    clock: { now: () => 0 },
    newId: () => "id",
  });
  await store.load();

  const root = new Hono();
  const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app: root });
  root.route(
    "/",
    createRelayApp({
      auth: { allowedHosts: [HOST], clientToken: () => CLIENT_TOKEN, mcpToken: () => MCP_TOKEN, tokenMatches, secretEquals, logger: SILENT },
      api: storeOnlyApi(store),
      events: { upgradeWebSocket, hub: createClientHub(), hello: () => ({ type: "link-changed", link: "disconnected" }), newId: () => "id" },
      assets: { model: files.model, background: files.background },
      mcp: {
        enabled: () => true,
        handler: createMcpHandler({
          handlers: {} as Parameters<typeof createMcpHandler>[0]["handlers"],
          onAuthorized: () => undefined,
          clock: { now: () => 0 },
          logger: SILENT,
          limits: { maxCallsPerMinute: MCP.maxCallsPerMinute, maxBodyBytes: MCP.maxBodyBytes },
        }),
      },
      web: null,
    }),
  );
  const server = serve({ fetch: root.fetch, port: 0, hostname: "127.0.0.1" });
  injectWebSocket(server);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  onTestFinished(
    () =>
      new Promise<void>((resolve) => {
        if ("closeAllConnections" in server) server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  const address = server.address();
  return typeof address === "object" && address !== null ? address.port : 0;
};

const protocolOf = (value: string | string[] | undefined): string | null => (typeof value === "string" ? value : null);

const send = (port: number, method: string, path: string, headers: Headers, body?: string): Promise<Reply> =>
  new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, method, path, headers: { host: HOST, ...headers } });
    const settle = (res: IncomingMessage) => resolve({ status: res.statusCode ?? 0, protocol: protocolOf(res.headers["sec-websocket-protocol"]) });
    req.on("response", (res) => {
      res.resume();
      settle(res);
    });
    req.on("upgrade", (res, socket) => {
      socket.destroy();
      settle(res);
    });
    req.on("error", reject);
    req.end(body);
  });

const bearer = (token: string): Headers => ({ authorization: `Bearer ${token}` });

const UPGRADE: Headers = {
  connection: "Upgrade",
  upgrade: "websocket",
  "sec-websocket-version": "13",
  "sec-websocket-key": Buffer.from("0123456789abcdef").toString("base64"),
};

const socketWith = (token: string): Headers => ({
  ...UPGRADE,
  "sec-websocket-protocol": `${RELAY.wsProtocol}, ${RELAY.wsTokenProtocolPrefix}${token}`,
});

const INITIALIZE = JSON.stringify({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } },
});

const ROUTES = {
  store: (port: number, headers: Headers) => send(port, "GET", RELAY_ROUTES.storeSnapshot.path, headers),
  model: (port: number, headers: Headers) => send(port, "GET", `${RELAY.modelsPrefix}builtin/${MODEL_NAME}/model.json`, headers),
  mcp: (port: number, headers: Headers) =>
    send(port, "POST", RELAY.mcpPath, { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers }, INITIALIZE),
  events: (port: number, headers: Headers) => send(port, "GET", RELAY.eventsPath, headers),
} as const;

const REJECTED: Reply = { status: 401, protocol: null };
const SERVED: Reply = { status: 200, protocol: null };

const GUARD_CASES: readonly { readonly route: keyof typeof ROUTES; readonly credential: string; readonly headers: Headers; readonly expected: Reply }[] = [
  { route: "store", credential: "トークン無し", headers: {}, expected: REJECTED },
  { route: "store", credential: "MCP のトークン", headers: bearer(MCP_TOKEN), expected: REJECTED },
  { route: "store", credential: "クライアントのトークン", headers: bearer(CLIENT_TOKEN), expected: SERVED },
  { route: "model", credential: "トークン無し", headers: {}, expected: REJECTED },
  { route: "model", credential: "MCP のトークン", headers: bearer(MCP_TOKEN), expected: REJECTED },
  { route: "model", credential: "クライアントのトークン", headers: bearer(CLIENT_TOKEN), expected: SERVED },
  { route: "mcp", credential: "トークン無し", headers: {}, expected: REJECTED },
  { route: "mcp", credential: "クライアントのトークン", headers: bearer(CLIENT_TOKEN), expected: REJECTED },
  { route: "mcp", credential: "MCP のトークン", headers: bearer(MCP_TOKEN), expected: SERVED },
  { route: "events", credential: "トークン無し", headers: UPGRADE, expected: REJECTED },
  { route: "events", credential: "MCP のトークン", headers: socketWith(MCP_TOKEN), expected: REJECTED },
  { route: "events", credential: "クライアントのトークン", headers: socketWith(CLIENT_TOKEN), expected: { status: 101, protocol: RELAY.wsProtocol } },
];

describe("createRelayApp: 経路ごとの認証", () => {
  it.each(GUARD_CASES)(
    "tr-relay-guards: 待ち受けた中継の $route は $credential で $expected.status を返す",
    async ({ route, headers, expected }) => {
      const port = await startRelayServer();

      const reply = await ROUTES[route](port, headers);

      expect(reply).toEqual(expected);
    },
  );
});

describe("createRelayApp: API の失敗のログ", () => {
  it("tr-rpc-failure: webRoot が在る中継でも、GET の経路の service が投げると、その経路の path を relay-route-failed に書く", async () => {
    const logged: { readonly event: string; readonly fields: LogFields }[] = [];
    const logger: Logger = {
      info: () => undefined,
      error: (event, fields) => {
        logged.push({ event, fields });
      },
    };
    const { upgradeWebSocket } = createNodeWebSocket({ app: new Hono() });
    const app = createRelayApp({
      auth: { allowedHosts: [HOST], clientToken: () => CLIENT_TOKEN, mcpToken: () => MCP_TOKEN, tokenMatches, secretEquals, logger: SILENT },
      api: { ...storeOnlyApi({ snapshot: unused, mutate: unused }), logger },
      events: { upgradeWebSocket, hub: createClientHub(), hello: () => ({ type: "link-changed", link: "disconnected" }), newId: () => "id" },
      assets: { model: async () => null, background: async () => null },
      mcp: { enabled: () => false, handler: async () => new Response(null, { status: 500 }) },
      web: async () => null,
    });

    const res = await app.request(`http://${HOST}${RELAY_ROUTES.storeSnapshot.path}`, { headers: { host: HOST, ...bearer(CLIENT_TOKEN) } });

    expect(res.status).toBe(500);
    expect(logged).toEqual([{ event: "relay-route-failed", fields: { route: RELAY_ROUTES.storeSnapshot.path } }]);
  });
});
