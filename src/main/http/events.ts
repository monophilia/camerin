import { Hono } from "hono";
import type { UpgradeWebSocket } from "hono/ws";
import { PRESENCE_MODES, RELAY } from "../../contract/types";
import type { PresenceMode, RelayServerEvent } from "../../contract/types";
import type { ClientHub } from "../services/client-hub";

type PresenceCandidate = Partial<Record<"type" | "mode", string>> | null;

const messageBytes = (data: string | Blob | ArrayBufferLike): number =>
  typeof data === "string" ? new TextEncoder().encode(data).length : data instanceof Blob ? data.size : data.byteLength;

const parsePresence = (data: string | Blob | ArrayBufferLike): PresenceMode | null => {
  if (typeof data !== "string") return null;
  const candidate = ((): PresenceCandidate => {
    try {
      return JSON.parse(data);
    } catch {
      return null;
    }
  })();
  return candidate?.type === "presence" ? (PRESENCE_MODES.find((mode) => mode === candidate.mode) ?? null) : null;
};

export const createEventsRoute = (deps: {
  upgradeWebSocket: UpgradeWebSocket;
  hub: ClientHub;
  hello: () => RelayServerEvent;
  newId: () => string;
}): Hono => {
  const route = new Hono();
  route.get(
    RELAY.eventsPath,
    (c, next) => (deps.hub.canAccept() ? next() : Promise.resolve(new Response(null, { status: 503 }))),
    deps.upgradeWebSocket(() => {
      const id = deps.newId();
      const detach: { current: () => void } = { current: () => undefined };
      return {
        onOpen: (_event, ws) => {
          detach.current = deps.hub.add({ id, send: (text) => ws.send(text) });
          ws.send(JSON.stringify(deps.hello()));
        },
        onMessage: (event, ws) => {
          if (messageBytes(event.data) > RELAY.maxWsMessageBytes) return ws.close(1009);
          const mode = parsePresence(event.data);
          return mode === null ? undefined : deps.hub.setPresence(id, mode);
        },
        onClose: () => detach.current(),
      };
    }),
  );
  return route;
};
