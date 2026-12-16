import type { PlatformCapabilities, PlatformPort, PlatformSocketHandlers, RelayEndpoint } from "../../src/contract/types";

export type RecordedRequest = {
  readonly url: string;
  readonly method: string;
  readonly authorization: string | null;
  readonly contentType: string | null;
  readonly cache: RequestCache | null;
  readonly body: string;
};

export type FakeSocket = {
  readonly url: string;
  readonly protocols: readonly string[];
  readonly sent: string[];
  readonly closed: { current: boolean };
  readonly receive: (event: object) => void;
  readonly receiveText: (text: string) => void;
  readonly drop: () => void;
};

export type PlatformReceiver = "presence-sample" | "tray-command" | "close-requested" | "second-instance";

export type FakePlatform = {
  readonly platform: PlatformPort;
  readonly receivers: PlatformReceiver[];
  readonly endpoint: { current: RelayEndpoint | null };
  readonly respond: { current: (request: Request) => Promise<Response> };
  readonly socketOpens: { current: boolean };
  readonly openCalls: { current: number };
  readonly holdEndpoint: { current: boolean };
  readonly heldEndpoints: (() => void)[];
  readonly holdSocket: { current: boolean };
  readonly heldSockets: (() => void)[];
  readonly requests: RecordedRequest[];
  readonly sockets: FakeSocket[];
};

export type FakeTimers = {
  readonly timers: { set(cb: () => void, ms: number): number; clear(handle: number): void };
  readonly delays: number[];
  readonly pendingCount: () => number;
  readonly advance: (ms: number) => Promise<void>;
};

const NO_CAPABILITIES: PlatformCapabilities = {
  presence: false,
  tray: false,
  localRelay: false,
  openModelsFolder: false,
  openOrcaApp: false,
  windowControl: false,
};

const SETTLE_ROUNDS = 10;

const nextMacrotask = (): Promise<void> => new Promise<void>((resolve) => setImmediate(resolve));

export const settle = async (rounds = SETTLE_ROUNDS): Promise<void> => {
  await nextMacrotask();
  return rounds > 1 ? settle(rounds - 1) : undefined;
};

export const createFakePlatform = (initial: RelayEndpoint | null, capabilities: Partial<PlatformCapabilities> = {}): FakePlatform => {
  const endpoint: { current: RelayEndpoint | null } = { current: initial };
  const receivers: PlatformReceiver[] = [];
  const respond: FakePlatform["respond"] = { current: async () => new Response(null, { status: 404 }) };
  const socketOpens = { current: true };
  const openCalls = { current: 0 };
  const holdEndpoint = { current: false };
  const heldEndpoints: (() => void)[] = [];
  const holdSocket = { current: false };
  const heldSockets: (() => void)[] = [];
  const requests: RecordedRequest[] = [];
  const sockets: FakeSocket[] = [];

  const held = <T>(hold: boolean, queue: (() => void)[], produce: () => T): Promise<T> =>
    hold ? new Promise<T>((resolve) => void queue.push(() => resolve(produce()))) : Promise.resolve(produce());

  const attach = (url: string, protocols: readonly string[], handlers: PlatformSocketHandlers) => {
    const closed = { current: false };
    const notifyClosed = (): void => {
      const first = !closed.current;
      closed.current = true;
      return first ? handlers.onClose() : undefined;
    };
    const sent: string[] = [];
    sockets.push({
      url,
      protocols,
      sent,
      closed,
      receive: (event) => handlers.onMessage(JSON.stringify(event)),
      receiveText: (text) => handlers.onMessage(text),
      drop: notifyClosed,
    });
    handlers.onOpen();
    return { send: (text: string) => void sent.push(text), close: notifyClosed };
  };

  const platform: PlatformPort = {
    kind: "web",
    capabilities: () => ({ ...NO_CAPABILITIES, ...capabilities }),
    loadConnection: async () => ({ ok: true, value: null }),
    saveConnection: async () => ({ ok: true, value: true }),
    relayEndpoint: () => {
      const value = endpoint.current;
      return held(holdEndpoint.current, heldEndpoints, () => ({ ok: true, value }) as const);
    },
    fetch: async (input, init) => {
      const request = new Request(input, init);
      requests.push({
        url: request.url,
        method: request.method,
        authorization: request.headers.get("authorization"),
        contentType: request.headers.get("content-type"),
        cache: init?.cache ?? null,
        body: await request.clone().text(),
      });
      return respond.current(request);
    },
    openSocket: (url, protocols, handlers) => {
      openCalls.current += 1;
      const opens = socketOpens.current;
      return held(holdSocket.current, heldSockets, () =>
        opens ? ({ ok: true, value: attach(url, protocols, handlers) } as const) : ({ ok: false, code: "relay-unreachable" } as const),
      );
    },
    onPresenceSample: () => void receivers.push("presence-sample"),
    onTrayCommand: () => void receivers.push("tray-command"),
    onCloseRequested: () => void receivers.push("close-requested"),
    onSecondInstance: () => void receivers.push("second-instance"),
    showWindow: async () => undefined,
    hideWindow: async () => undefined,
    setTrayTitle: async () => undefined,
    notify: async () => undefined,
    openExternal: async () => ({ ok: false, code: "open-failed" }),
    openOrcaApp: async () => ({ ok: false, code: "orca-app-missing" }),
    openModelsFolder: async () => ({ ok: false, code: "model-folder-failed" }),
    copyText: async () => false,
    quit: async () => undefined,
  };

  return { platform, receivers, endpoint, respond, socketOpens, openCalls, holdEndpoint, heldEndpoints, holdSocket, heldSockets, requests, sockets };
};

type PendingTimer = { readonly handle: number; readonly at: number; readonly cb: () => void };

export const createFakeTimers = (): FakeTimers => {
  const now = { current: 0 };
  const nextHandle = { current: 1 };
  const pending = new Map<number, PendingTimer>();
  const delays: number[] = [];

  const nextDue = (limit: number): PendingTimer | undefined =>
    [...pending.values()].filter((timer) => timer.at <= limit).sort((a, b) => a.at - b.at || a.handle - b.handle)[0];

  const runUntil = async (target: number): Promise<void> => {
    const due = nextDue(target);
    if (due === undefined) return;
    pending.delete(due.handle);
    now.current = due.at;
    due.cb();
    await settle();
    return runUntil(target);
  };

  return {
    timers: {
      set: (cb, ms) => {
        const handle = nextHandle.current;
        nextHandle.current += 1;
        delays.push(ms);
        pending.set(handle, { handle, at: now.current + ms, cb });
        return handle;
      },
      clear: (handle) => void pending.delete(handle),
    },
    delays,
    pendingCount: () => pending.size,
    advance: async (ms) => {
      const target = now.current + ms;
      await runUntil(target);
      now.current = target;
    },
  };
};
