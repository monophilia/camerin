import { Hono } from "hono";
import type { UpgradeWebSocket } from "hono/ws";
import { PRESENCE_MODES, RELAY } from "../../contract/types";
import type { RelayClientEvent, RelayServerEvent } from "../../contract/types";
import { isOrcaWatchChatRequest } from "../../shared/guards/ipc";
import { type Guard, literal, oneOf, shape } from "../../shared/guards/primitives";
import type { ClientHub } from "../services/client-hub";

type PresenceEvent = Extract<RelayClientEvent, { readonly type: "presence" }>;
type WatchEvent = Extract<RelayClientEvent, { readonly type: "watch" }>;

const isPresenceEvent = shape<PresenceEvent>({ type: literal("presence"), mode: oneOf(PRESENCE_MODES) });
const isWatchType = shape<Pick<WatchEvent, "type">>({ type: literal("watch") });
const isWatchEvent: Guard<WatchEvent> = (value): value is WatchEvent => isWatchType(value) && isOrcaWatchChatRequest(value);

const messageBytes = (data: string | Blob | ArrayBufferLike): number =>
  typeof data === "string" ? new TextEncoder().encode(data).length : data instanceof Blob ? data.size : data.byteLength;

const readJson = (text: string) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const parseClientEvent = (data: string | Blob | ArrayBufferLike): RelayClientEvent | null => {
  if (typeof data !== "string") return null;
  const candidate = readJson(data);
  return isPresenceEvent(candidate) || isWatchEvent(candidate) ? candidate : null;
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
          const message = parseClientEvent(event.data);
          if (message === null) return undefined;
          switch (message.type) {
            case "presence":
              return deps.hub.setPresence(id, message.mode);
            case "watch":
              return deps.hub.setWatch(id, message.chatId);
          }
        },
        onClose: () => detach.current(),
      };
    }),
  );
  return route;
};
