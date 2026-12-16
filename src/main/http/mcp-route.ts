import { Hono } from "hono";
import { RELAY } from "../../contract/types";

export type McpRouteDeps = {
  enabled: () => boolean;
  handler: (request: Request) => Promise<Response>;
};

export const createMcpRoute = (deps: McpRouteDeps): Hono => {
  const app = new Hono();
  app.all(RELAY.mcpPath, async (c) => (deps.enabled() ? await deps.handler(c.req.raw) : c.body(null, 404)));
  return app;
};
