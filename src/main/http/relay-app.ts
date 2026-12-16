import { Hono } from "hono";
import { RELAY, RELAY_ROUTES, RELAY_WEB_CONTENT_SECURITY_POLICY } from "../../contract/types";
import { createApiRoutes } from "./api-routes";
import type { RelayApiDeps } from "./api-routes";
import { createAssetsRoute } from "./assets-route";
import type { AssetFile, AssetFilesPort } from "./assets-route";
import { createAuthGuards } from "./auth";
import type { AuthDeps } from "./auth";
import { createEventsRoute } from "./events";
import { createMcpRoute } from "./mcp-route";
import type { McpRouteDeps } from "./mcp-route";

export type WebFiles = (rel: string) => Promise<AssetFile | null>;

export type RelayAppDeps = {
  readonly auth: AuthDeps;
  readonly api: RelayApiDeps;
  readonly events: Parameters<typeof createEventsRoute>[0];
  readonly assets: AssetFilesPort;
  readonly mcp: McpRouteDeps;
  readonly web: WebFiles | null;
};

const WEB_INDEX = "index.html";

const within = (path: string, prefix: string): boolean => {
  const base = prefix.endsWith("/") ? prefix.slice(0, -1) : prefix;
  return path === base || path.startsWith(`${base}/`);
};

const isRelayPath = (path: string): boolean =>
  [RELAY.apiPrefix, RELAY.assetsPrefix, RELAY.mcpPath, RELAY.healthPath].some((prefix) => within(path, prefix));

const createWebRoute = (web: WebFiles): Hono => {
  const route = new Hono();
  route.get("*", async (c) => {
    const path = c.req.path;
    if (isRelayPath(path)) return c.notFound();
    const file = await web(path === "/" ? WEB_INDEX : path.slice(1));
    return file === null
      ? c.notFound()
      : c.body(file.bytes, 200, { "content-type": file.contentType, "content-security-policy": RELAY_WEB_CONTENT_SECURITY_POLICY });
  });
  return route;
};

export const createRelayApp = (deps: RelayAppDeps): Hono => {
  const guards = createAuthGuards(deps.auth);
  const app = new Hono();
  app.use("*", guards.host);
  app.get(RELAY.healthPath, (c) => c.json({ ok: true }));
  for (const { path } of Object.values(RELAY_ROUTES)) app.use(path, guards.client);
  app.use(RELAY.eventsPath, guards.clientSocket);
  app.use(`${RELAY.assetsPrefix}*`, guards.client);
  app.use(RELAY.mcpPath, guards.mcp);
  app.route("/", createApiRoutes(deps.api));
  app.route("/", createEventsRoute(deps.events));
  app.route("/", createAssetsRoute({ files: deps.assets }));
  app.route("/", createMcpRoute(deps.mcp));
  if (deps.web !== null) app.route("/", createWebRoute(deps.web));
  return app;
};
