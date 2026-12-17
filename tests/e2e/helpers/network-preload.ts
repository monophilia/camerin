import { appendFileSync, readFileSync } from "node:fs";

type Stub = { readonly prefix: string; readonly status: number; readonly body: string };

const NETWORK_ENV = { stubsFile: "CAMERIN_E2E_STUBS_FILE", blockedFile: "CAMERIN_E2E_BLOCKED_FILE" } as const;
const LOOPBACK_HOSTS: readonly string[] = ["127.0.0.1", "localhost", "[::1]"];

const requiredEnv = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} が無い`);
  return value;
};

const stubsFile = requiredEnv(NETWORK_ENV.stubsFile);
const blockedFile = requiredEnv(NETWORK_ENV.blockedFile);

const readStubs = (): readonly Stub[] => {
  const parsed: Stub[] = JSON.parse(readFileSync(stubsFile, "utf8"));
  return parsed;
};

const realFetch = globalThis.fetch;

const urlOf = (input: Parameters<typeof fetch>[0]): string => (typeof input === "string" ? input : input instanceof URL ? input.href : input.url);

const guardedFetch = (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]): Promise<Response> => {
  const url = urlOf(input);
  const stub = readStubs().findLast((entry) => url.startsWith(entry.prefix));
  if (stub !== undefined) {
    return Promise.resolve(new Response(stub.body, { status: stub.status, headers: { "content-type": "application/json" } }));
  }
  if (LOOPBACK_HOSTS.includes(new URL(url).hostname)) return realFetch(input, init);
  appendFileSync(blockedFile, `${url}\n`, "utf8");
  return Promise.reject(new TypeError("blocked external request"));
};

Object.defineProperty(globalThis, "fetch", { configurable: true, writable: true, value: guardedFetch });

export type { Stub };
