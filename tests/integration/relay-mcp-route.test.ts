import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { MCP, RELAY } from "../../src/contract/types";
import { createMcpHandler } from "../../src/main/adapters/mcp-server";
import { secretEquals, tokenMatches } from "../../src/main/adapters/mcp-token";
import { createAuthGuards } from "../../src/main/http/auth";
import { createMcpRoute } from "../../src/main/http/mcp-route";

const MCP_TOKEN = "M".repeat(43);
const HOST = "localhost:47821";

const build = (enabled: boolean) => {
  const authorized = { count: 0 };
  const handler = createMcpHandler({
    handlers: {
      heartbeat: async () => ({ ok: true, value: { pendingOutbox: 0, openQuestions: 0, heartbeatHintMs: 1 } }),
    } as never,
    onAuthorized: () => {
      authorized.count += 1;
    },
    clock: { now: () => 0 },
    logger: { info: () => undefined, error: () => undefined },
    limits: { maxCallsPerMinute: MCP.maxCallsPerMinute, maxBodyBytes: MCP.maxBodyBytes },
  });
  const guards = createAuthGuards({
    allowedHosts: [HOST],
    clientToken: () => "C".repeat(43),
    mcpToken: () => MCP_TOKEN,
    tokenMatches,
    secretEquals,
    logger: { info: () => undefined, error: () => undefined },
  });
  const app = new Hono();
  app.use(RELAY.mcpPath, guards.mcp);
  app.route("/", createMcpRoute({ enabled: () => enabled, handler }));
  return { app, authorized };
};

const initialize = (app: Hono, authorization: string) =>
  app.request(`http://${HOST}${RELAY.mcpPath}`, {
    method: "POST",
    headers: { host: HOST, authorization, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } },
    }),
  });

describe("relay mcp route", () => {
  it("tr-mcp-route: settings.mcp.enabled が false の時は 404 で onAuthorized を呼ばず、true の時は MCP のトークンで initialize が 200", async () => {
    const disabled = build(false);
    const enabled = build(true);

    const off = await initialize(disabled.app, `Bearer ${MCP_TOKEN}`);
    const on = await initialize(enabled.app, `Bearer ${MCP_TOKEN}`);
    const wrong = await initialize(enabled.app, "Bearer wrong");

    expect([off.status, disabled.authorized.count]).toEqual([404, 0]);
    expect([on.status, enabled.authorized.count, wrong.status]).toEqual([200, 1, 401]);
  });
});
