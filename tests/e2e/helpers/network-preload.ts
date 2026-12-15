import { createRequire } from "node:module";

type Stub = { readonly prefix: string; readonly status: number; readonly body: string };

type Network = { readonly stubs: Stub[]; readonly blocked: string[]; readonly notifications: string[] };

type NotificationClass = { readonly prototype: object };

const STUBS_ENV = "CHARACTER_ROOM_E2E_STUBS";
const NETWORK_KEY = "__characterRoomE2eNetwork";
const LOOPBACK_HOSTS: readonly string[] = ["127.0.0.1", "localhost", "[::1]"];

const parseStubs = (text: string | undefined): Stub[] => {
  const parsed: Stub[] = text === undefined || text === "" ? [] : JSON.parse(text);
  return parsed;
};

const network: Network = { stubs: parseStubs(process.env[STUBS_ENV]), blocked: [], notifications: [] };
Reflect.set(globalThis, NETWORK_KEY, network);

const realFetch = globalThis.fetch;

const urlOf = (input: Parameters<typeof fetch>[0]): string => (typeof input === "string" ? input : input instanceof URL ? input.href : input.url);

const guardedFetch = (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]): Promise<Response> => {
  const url = urlOf(input);
  const stub = network.stubs.findLast((entry) => url.startsWith(entry.prefix));
  if (stub !== undefined) {
    return Promise.resolve(new Response(stub.body, { status: stub.status, headers: { "content-type": "application/json" } }));
  }
  if (LOOPBACK_HOSTS.includes(new URL(url).hostname)) return realFetch(input, init);
  network.blocked.push(url);
  return Promise.reject(new TypeError("blocked external request"));
};

Object.defineProperty(globalThis, "fetch", { configurable: true, writable: true, value: guardedFetch });

const electron: { readonly Notification: NotificationClass } = createRequire(import.meta.url)("electron");

Object.defineProperty(electron.Notification.prototype, "show", {
  configurable: true,
  writable: true,
  value(this: { readonly title?: string }): void {
    network.notifications.push(String(this.title ?? ""));
  },
});

export type { Network, Stub };
