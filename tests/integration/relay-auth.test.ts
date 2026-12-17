import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { RELAY } from "../../src/contract/types";
import type { LogFields, Logger } from "../../src/contract/types";
import { secretEquals, tokenMatches } from "../../src/main/adapters/mcp-token";
import { createAuthGuards } from "../../src/main/http/auth";

type LogRecord = { readonly level: "info" | "error"; readonly event: string; readonly fields: LogFields };

const CLIENT_TOKEN = "C".repeat(43);
const MCP_TOKEN = "M".repeat(43);
const HOST = "localhost:47821";
const SECRET_BODY = "秘密の本文";
const SILENT: Logger = { info: () => undefined, error: () => undefined };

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

const buildApp = (logger: Logger = SILENT) => {
  const guards = createAuthGuards({
    allowedHosts: [HOST, "127.0.0.1:47821"],
    clientToken: () => CLIENT_TOKEN,
    mcpToken: () => MCP_TOKEN,
    tokenMatches,
    secretEquals,
    logger,
  });
  const app = new Hono();
  app.use("*", guards.host);
  app.use("/client/*", guards.client);
  app.use("/mcp/*", guards.mcp);
  app.use("/ws/*", guards.clientSocket);
  app.all("*", (c) => c.json({ reached: true }));
  return app;
};

const get = (path: string, headers: Record<string, string>) => buildApp().request(`http://${HOST}${path}`, { headers });

describe("relay auth: host", () => {
  it("tr-auth-host: 許可に無い Host は 403 で次へ進まず、大文字の許可済み Host は通る", async () => {
    const evil = await get("/health", { host: "evil.example:47821" });
    const upper = await get("/health", { host: "LOCALHOST:47821" });

    expect([evil.status, upper.status]).toEqual([403, 200]);
    expect(await evil.text()).not.toContain("reached");
  });
});

describe("relay auth: bearer", () => {
  it.each([
    { name: "Bearer 無し", headers: {} },
    { name: "違う値", headers: { authorization: "Bearer wrong" } },
    { name: "MCP のトークン", headers: { authorization: `Bearer ${MCP_TOKEN}` } },
    { name: "Bearer でない形", headers: { authorization: CLIENT_TOKEN } },
  ])("tr-auth-bearer: client の経路は $name を 401 と www-authenticate: Bearer で止める", async ({ headers }) => {
    const res = await get("/client/x", { host: HOST, ...headers });

    expect([res.status, res.headers.get("www-authenticate")]).toEqual([401, "Bearer"]);
    expect(await res.text()).not.toContain("reached");
  });

  it("tr-auth-bearer: client の経路はクライアントのトークンを通し、mcp の経路は MCP のトークンだけを通す", async () => {
    const client = await get("/client/x", { host: HOST, authorization: `Bearer ${CLIENT_TOKEN}` });
    const mcpOk = await get("/mcp/x", { host: HOST, authorization: `Bearer ${MCP_TOKEN}` });
    const mcpWithClient = await get("/mcp/x", { host: HOST, authorization: `Bearer ${CLIENT_TOKEN}` });

    expect([client.status, mcpOk.status, mcpWithClient.status, mcpWithClient.headers.get("www-authenticate")]).toEqual([200, 200, 401, "Bearer"]);
  });

  it.each([
    { name: "ヘッダ無し", protocol: undefined },
    { name: "プロトコルだけ", protocol: RELAY.wsProtocol },
    { name: "トークンだけ", protocol: `${RELAY.wsTokenProtocolPrefix}${CLIENT_TOKEN}` },
    { name: "違うトークン", protocol: `${RELAY.wsProtocol}, ${RELAY.wsTokenProtocolPrefix}wrong` },
    { name: "MCP のトークン", protocol: `${RELAY.wsProtocol}, ${RELAY.wsTokenProtocolPrefix}${MCP_TOKEN}` },
    { name: "正しいトークンを camerin.v1 より先に並べた要求", protocol: `${RELAY.wsTokenProtocolPrefix}${CLIENT_TOKEN},${RELAY.wsProtocol}` },
  ])("tr-auth-bearer: clientSocket は $name を 401 で止める", async ({ protocol }) => {
    const res = await get("/ws/events", protocol === undefined ? { host: HOST } : { host: HOST, "sec-websocket-protocol": protocol });

    expect([res.status, res.headers.get("www-authenticate")]).toEqual([401, "Bearer"]);
  });

  it("tr-auth-bearer: clientSocket は先頭の camerin.v1 と正しいトークンが揃う時だけ通す", async () => {
    const res = await get("/ws/events", {
      host: HOST,
      "sec-websocket-protocol": `${RELAY.wsProtocol},${RELAY.wsTokenProtocolPrefix}${CLIENT_TOKEN}`,
    });

    expect(res.status).toBe(200);
  });
});

describe("relay auth: mcp の拒否のログ", () => {
  it("tr-auth-mcp-rejected: mcp の guard が止めた時だけ mcp-rejected（code: mcp-unauthorized）を error で書き、ログにトークンと本文を含めない", async () => {
    const { logger, logged } = makeLogger();
    const app = buildApp(logger);
    const post = (path: string, headers: Record<string, string>) =>
      app.request(`http://${HOST}${path}`, { method: "POST", headers: { host: HOST, ...headers }, body: SECRET_BODY });

    const withoutToken = await post("/mcp/x", {});
    const withClientToken = await post("/mcp/x", { authorization: `Bearer ${CLIENT_TOKEN}` });
    const withMcpToken = await post("/mcp/x", { authorization: `Bearer ${MCP_TOKEN}` });
    const clientRejected = await post("/client/x", { authorization: `Bearer ${MCP_TOKEN}` });
    const socketRejected = await post("/ws/events", { "sec-websocket-protocol": `${RELAY.wsProtocol}, ${RELAY.wsTokenProtocolPrefix}${MCP_TOKEN}` });
    const hostRejected = await post("/mcp/x", { host: "evil.example:47821", authorization: `Bearer ${CLIENT_TOKEN}` });
    const serialized = JSON.stringify(logged);

    expect([withoutToken, withClientToken, withMcpToken, clientRejected, socketRejected, hostRejected].map((res) => res.status)).toEqual([
      401, 401, 200, 401, 401, 403,
    ]);
    expect(logged).toEqual([
      { level: "error", event: "mcp-rejected", fields: { code: "mcp-unauthorized" } },
      { level: "error", event: "mcp-rejected", fields: { code: "mcp-unauthorized" } },
    ]);
    expect([CLIENT_TOKEN, MCP_TOKEN, SECRET_BODY].filter((secret) => serialized.includes(secret))).toEqual([]);
  });
});
