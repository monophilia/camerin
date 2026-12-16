import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNodeWebSocket } from "@hono/node-ws";
import { Hono } from "hono";
import { describe, expect, it, onTestFinished } from "vitest";
import { RELAY } from "../../src/contract/types";
import { createAssetFiles } from "../../src/main/adapters/asset-files";
import { secretEquals, tokenMatches } from "../../src/main/adapters/mcp-token";
import type { RelayApiDeps } from "../../src/main/http/api-routes";
import { createRelayApp } from "../../src/main/http/relay-app";
import { createClientHub } from "../../src/main/services/client-hub";

const HOST = "127.0.0.1:47821";
const CLIENT_TOKEN = "C".repeat(43);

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
