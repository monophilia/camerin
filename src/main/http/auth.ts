import type { MiddlewareHandler } from "hono";
import { RELAY } from "../../contract/types";
import type { Logger } from "../../contract/types";

export type AuthDeps = {
  allowedHosts: readonly string[];
  clientToken: () => string;
  mcpToken: () => string;
  tokenMatches: (header: string | undefined, token: string) => boolean;
  secretEquals: (given: string, expected: string) => boolean;
  logger: Logger;
};

export type AuthGuards = {
  host: MiddlewareHandler;
  client: MiddlewareHandler;
  mcp: MiddlewareHandler;
  clientSocket: MiddlewareHandler;
};

const unauthorized = (): Response =>
  new Response(null, { status: 401, headers: { "www-authenticate": "Bearer" } });

export const createAuthGuards = (deps: AuthDeps): AuthGuards => {
  const bearer =
    (token: () => string, onRejected: () => void): MiddlewareHandler =>
    (c, next) => {
      if (deps.tokenMatches(c.req.header("authorization"), token())) return next();
      onRejected();
      return Promise.resolve(unauthorized());
    };

  return {
    host: (c, next) =>
      deps.allowedHosts.includes((c.req.header("host") ?? "").toLowerCase())
        ? next()
        : Promise.resolve(new Response(null, { status: 403 })),
    client: bearer(deps.clientToken, () => undefined),
    mcp: bearer(deps.mcpToken, () => deps.logger.error("mcp-rejected", { code: "mcp-unauthorized" })),
    clientSocket: (c, next) => {
      const values = (c.req.header("sec-websocket-protocol") ?? "").split(",").map((value) => value.trim());
      const token = values.find((value) => value.startsWith(RELAY.wsTokenProtocolPrefix));
      const accepted =
        values[0] === RELAY.wsProtocol &&
        token !== undefined &&
        deps.secretEquals(token.slice(RELAY.wsTokenProtocolPrefix.length), deps.clientToken());
      return accepted ? next() : Promise.resolve(unauthorized());
    },
  };
};
