import { request } from "node:http";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { EMPTY_STORE, FIELD_CHAR_LIMITS, RELAY } from "../../src/contract/types";
import type { RelayServerEvent } from "../../src/contract/types";
import { secretEquals, tokenMatches } from "../../src/main/adapters/mcp-token";
import { createAuthGuards } from "../../src/main/http/auth";
import { createEventsRoute } from "../../src/main/http/events";
import { createClientHub } from "../../src/main/services/client-hub";

const CLIENT_TOKEN = "C".repeat(43);
const GOOD_PROTOCOLS = [RELAY.wsProtocol, `${RELAY.wsTokenProtocolPrefix}${CLIENT_TOKEN}`];

const HELLO: RelayServerEvent = {
  type: "hello",
  store: EMPTY_STORE,
  link: "disconnected",
  tts: { phase: "absent", receivedBytes: 0, totalBytes: 0, failure: null, installedPaths: null },
};

const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

const startRelay = async () => {
  const hub = createClientHub();
  const app = new Hono();
  const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });
  const guards = createAuthGuards({
    allowedHosts: [],
    clientToken: () => CLIENT_TOKEN,
    mcpToken: () => "M".repeat(43),
    tokenMatches,
    secretEquals,
    logger: { info: () => undefined, error: () => undefined },
  });
  app.use(RELAY.eventsPath, guards.clientSocket);
  let ids = 0;
  app.route("/", createEventsRoute({ upgradeWebSocket, hub, hello: () => HELLO, newId: () => `id-${(ids += 1)}` }));
  const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
  injectWebSocket(server);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  closers.push(
    () =>
      new Promise<void>((resolve) => {
        if ("closeAllConnections" in server) server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  return { hub, port };
};

type Opened = { socket: WebSocket; messages: string[]; closed: Promise<number>; nextMessage: () => Promise<string> };

const openSocket = (port: number, protocols: string[] = GOOD_PROTOCOLS): Promise<Opened> =>
  new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}${RELAY.eventsPath}`, protocols);
    const messages: string[] = [];
    const waiting: Array<(text: string) => void> = [];
    const closed = new Promise<number>((done) => socket.addEventListener("close", (event) => done(event.code)));
    socket.addEventListener("message", (event) => {
      const text = String(event.data);
      const waiter = waiting.shift();
      return waiter === undefined ? messages.push(text) : waiter(text);
    });
    const nextMessage = () => {
      const queued = messages.shift();
      return queued === undefined ? new Promise<string>((done) => waiting.push(done)) : Promise.resolve(queued);
    };
    socket.addEventListener("error", () => reject(new Error("websocket did not open")));
    socket.addEventListener("open", () => {
      closers.push(async () => socket.close());
      resolve({ socket, messages, closed, nextMessage });
    });
  });

const upgradeStatus = (port: number, protocols: string | undefined): Promise<number> =>
  new Promise((resolve, reject) => {
    const req = request({
      host: "127.0.0.1",
      port,
      path: RELAY.eventsPath,
      headers: {
        connection: "Upgrade",
        upgrade: "websocket",
        "sec-websocket-version": "13",
        "sec-websocket-key": Buffer.from("0123456789abcdef").toString("base64"),
        ...(protocols === undefined ? {} : { "sec-websocket-protocol": protocols }),
      },
    });
    req.on("response", (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("upgrade", (res, socket) => {
      socket.destroy();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    req.end();
  });

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50));

describe("relay events: auth", () => {
  it("tr-ws-auth: サブプロトコル無し・違うトークンは 401、正しければ開いて camerin.v1 を選ぶ", async () => {
    const { port } = await startRelay();

    const none = await upgradeStatus(port, undefined);
    const wrong = await upgradeStatus(port, `${RELAY.wsProtocol}, ${RELAY.wsTokenProtocolPrefix}${"X".repeat(43)}`);
    const opened = await openSocket(port);

    expect([none, wrong]).toEqual([401, 401]);
    expect(opened.socket.protocol).toBe("camerin.v1");
  });
});

describe("relay events: hello and broadcast", () => {
  it("tr-ws-hello: 最初のメッセージは hello、broadcast は開いている 2 本の両方に届く", async () => {
    const { hub, port } = await startRelay();
    const first = await openSocket(port);
    const second = await openSocket(port);

    const firstHello = JSON.parse(await first.nextMessage());
    const secondHello = JSON.parse(await second.nextMessage());
    hub.broadcast({ type: "store-changed", store: EMPTY_STORE });
    const changes = [JSON.parse(await first.nextMessage()), JSON.parse(await second.nextMessage())];

    expect([firstHello.type, secondHello.type]).toEqual(["hello", "hello"]);
    expect(Object.keys(firstHello).sort()).toEqual(["link", "store", "tts", "type"]);
    expect(changes.map((event) => event.type)).toEqual(["store-changed", "store-changed"]);
  });
});

describe("relay events: presence", () => {
  it("tr-ws-presence: presence で在席が変わり、形の合わないメッセージは捨てて閉じない", async () => {
    const { hub, port } = await startRelay();
    const opened = await openSocket(port);
    await opened.nextMessage();
    expect(hub.presenceMode()).toBe("hidden");

    opened.socket.send("not json");
    opened.socket.send(JSON.stringify({ type: "presence", mode: "bogus" }));
    opened.socket.send(JSON.stringify({ type: "other" }));
    opened.socket.send(JSON.stringify({ type: "presence", mode: "manual" }));
    await settle();

    expect(hub.presenceMode()).toBe("manual");
    expect(opened.socket.readyState).toBe(WebSocket.OPEN);

    opened.socket.close();
    await opened.closed;
    await settle();
    expect(hub.presenceMode()).toBe("hidden");
  });
});

describe("relay events: watch", () => {
  it("tr-ws-watch: watch でその接続の見ているチャットが変わり、chatId の形が合わない watch は捨てて閉じない。閉じるとその watch が外れる", async () => {
    const { hub, port } = await startRelay();
    const opened = await openSocket(port);
    await opened.nextMessage();

    opened.socket.send(JSON.stringify({ type: "watch", chatId: "c1" }));
    opened.socket.send(JSON.stringify({ type: "watch", chatId: 1 }));
    opened.socket.send(JSON.stringify({ type: "watch" }));
    opened.socket.send(JSON.stringify({ type: "watch", chatId: "c".repeat(FIELD_CHAR_LIMITS.chatId + 1) }));
    await settle();

    expect(hub.watchedChats()).toEqual(["c1"]);
    expect(opened.socket.readyState).toBe(WebSocket.OPEN);

    opened.socket.send(JSON.stringify({ type: "watch", chatId: "c".repeat(FIELD_CHAR_LIMITS.chatId) }));
    await settle();
    expect(hub.watchedChats()).toEqual(["c".repeat(FIELD_CHAR_LIMITS.chatId)]);

    opened.socket.close();
    await opened.closed;
    await settle();
    expect(hub.watchedChats()).toEqual([]);
  });
});

describe("relay events: limits", () => {
  it("tr-ws-limits: 上限ちょうどのメッセージでは閉じず、1 バイト超えると 1009 で閉じる", async () => {
    const { hub, port } = await startRelay();
    const opened = await openSocket(port);
    await opened.nextMessage();

    opened.socket.send("a".repeat(RELAY.maxWsMessageBytes));
    await settle();
    expect(opened.socket.readyState).toBe(WebSocket.OPEN);

    opened.socket.send(JSON.stringify({ type: "presence", mode: "manual" }));
    await settle();
    expect(hub.presenceMode()).toBe("manual");

    opened.socket.send("a".repeat(RELAY.maxWsMessageBytes + 1));
    const closeCode = await opened.closed;

    expect(closeCode).toBe(1009);
  });

  it("tr-ws-limits: 5 本開いた状態の 6 本目は 503 で、開いている 5 本は影響を受けない", async () => {
    const { port } = await startRelay();
    const sockets = await Promise.all(Array.from({ length: RELAY.maxClients }, () => openSocket(port)));

    const status = await upgradeStatus(port, GOOD_PROTOCOLS.join(", "));

    expect(status).toBe(503);
    expect(sockets.every((entry) => entry.socket.readyState === WebSocket.OPEN)).toBe(true);
  });
});
