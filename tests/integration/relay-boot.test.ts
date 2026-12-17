import { spawn } from "node:child_process";
import { watch } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { DEFAULT_SETTINGS, EMPTY_STORE, MCP, RELAY, RELAY_ENV, RELAY_ROUTES } from "../../src/contract/types";
import type { PresenceMode, RelayServerEvent, StoreData, StoreMutation } from "../../src/contract/types";

type Exit = { readonly code: number | null; readonly signal: NodeJS.Signals | null };

type Relay = {
  readonly port: number;
  readonly dataDir: string;
  readonly exited: Promise<Exit>;
  readonly ready: Promise<boolean>;
  signal(name: NodeJS.Signals): void;
  closeStdin(): void;
  stderr(): string;
};

type Events = {
  readonly socket: WebSocket;
  readonly closed: Promise<void>;
  next(): Promise<RelayServerEvent>;
  until(match: (event: RelayServerEvent) => boolean): Promise<readonly RelayServerEvent[]>;
};

const REPO = resolve(import.meta.dirname, "../..");
const ENTRY = join(REPO, "src/main/app/relay-entry.ts");
const ASSET_ROOT = join(REPO, "tests/fixtures");
const LOG_DIR = "logs";
const LOG_FILE = "app.log";
const LOOPBACK = "127.0.0.1";
const SHUTDOWN_LIMIT_MS = 5000;
const MODE_CHECKS = 50;
const PROCESS_TEST_TIMEOUT_MS = 30000;
const SIDECAR_NONCE = "00112233445566778899aabbccddeeff";
const SIDECAR_NONCE_HEADER = "x-camerin-sidecar-nonce";

const MCP_ENABLED_STORE: StoreData = {
  ...EMPTY_STORE,
  settings: {
    ...DEFAULT_SETTINGS,
    voice: { ...DEFAULT_SETTINGS.voice, enabled: false },
    mcp: { ...DEFAULT_SETTINGS.mcp, enabled: true },
  },
};

const freePort = (): Promise<number> =>
  new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, LOOPBACK, () => {
      const address = probe.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      probe.close(() => done(port));
    });
  });

const canConnect = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const socket = connect(port, LOOPBACK);
    socket.once("connect", () => {
      socket.destroy();
      done(true);
    });
    socket.once("error", () => done(false));
  });

const listeningLogged = (dataDir: string): Promise<boolean> =>
  readFile(join(dataDir, LOG_DIR, LOG_FILE), "utf8").then(
    (text) => text.includes("relay-listening"),
    () => false,
  );

const waitListening = (dataDir: string, exited: Promise<Exit>): Promise<boolean> =>
  new Promise((done) => {
    const watcher = watch(join(dataDir, LOG_DIR));
    const finish = (value: boolean): void => {
      watcher.close();
      done(value);
    };
    const check = (): void => {
      void listeningLogged(dataDir).then((found) => (found ? finish(true) : undefined));
    };
    watcher.on("change", check);
    void exited.then(() => finish(false));
    check();
  });

const withinLimit = (exited: Promise<Exit>, ms: number): Promise<Exit | null> =>
  new Promise((done) => {
    const timer = setTimeout(() => done(null), ms);
    void exited.then((exit) => {
      clearTimeout(timer);
      done(exit);
    });
  });

const definedOnly = (env: Readonly<Record<string, string | undefined>>): Record<string, string> =>
  Object.fromEntries(Object.entries(env).flatMap(([key, value]): [string, string][] => (value === undefined ? [] : [[key, value]])));

const startRelay = async (
  overrides: Readonly<Record<string, string | undefined>> = {},
  store: StoreData | null = null,
  stdin: "ignore" | "pipe" = "ignore",
): Promise<Relay> => {
  const dataDir = await mkdtemp(join(tmpdir(), "relay-boot-"));
  await mkdir(join(dataDir, LOG_DIR));
  if (store !== null) await writeFile(join(dataDir, "store.json"), JSON.stringify(store));
  const port = await freePort();
  const env = definedOnly({
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    [RELAY_ENV.dataDir]: dataDir,
    [RELAY_ENV.assetRoot]: ASSET_ROOT,
    [RELAY_ENV.port]: String(port),
    [RELAY_ENV.orcaCli]: join(dataDir, "no-orca-cli"),
    ...overrides,
  });
  const child = spawn("bun", [ENTRY], { cwd: REPO, env, stdio: [stdin, "ignore", "pipe"] });
  const stderrChunks: string[] = [];
  child.stderr?.setEncoding("utf8");
  child.stderr?.on("data", (chunk: string) => stderrChunks.push(chunk));
  const exited = new Promise<Exit>((done) => child.once("exit", (code, signal) => done({ code, signal })));
  onTestFinished(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    await exited;
    await rm(dataDir, { recursive: true, force: true });
  });
  return {
    port,
    dataDir,
    exited,
    ready: waitListening(dataDir, exited),
    signal: (name) => {
      child.kill(name);
    },
    closeStdin: () => {
      child.stdin?.end();
    },
    stderr: () => stderrChunks.join(""),
  };
};

const fetchHealth = (port: number): Promise<{ status: number; body: unknown; nonce: string | null } | null> =>
  fetch(`http://${LOOPBACK}:${port}${RELAY.healthPath}`).then(
    async (res) => ({ status: res.status, body: await res.json(), nonce: res.headers.get(SIDECAR_NONCE_HEADER) }),
    () => null,
  );

const readToken = (dataDir: string, file: string): Promise<string> =>
  readFile(join(dataDir, file), "utf8").then(
    (text) => text.trim(),
    () => "",
  );

const openEvents = (port: number, token: string): Promise<Events> =>
  new Promise((done, fail) => {
    const socket = new WebSocket(`ws://${LOOPBACK}:${port}${RELAY.eventsPath}`, [RELAY.wsProtocol, `${RELAY.wsTokenProtocolPrefix}${token}`]);
    const queued: RelayServerEvent[] = [];
    const waiting: Array<(event: RelayServerEvent) => void> = [];
    const closed = new Promise<void>((close) => socket.addEventListener("close", () => close()));
    socket.addEventListener("message", (message) => {
      const event: RelayServerEvent = JSON.parse(String(message.data));
      const waiter = waiting.shift();
      return waiter === undefined ? queued.push(event) : waiter(event);
    });
    const next = (): Promise<RelayServerEvent> => {
      const head = queued.shift();
      return head === undefined ? new Promise((take) => waiting.push(take)) : Promise.resolve(head);
    };
    const until = async (match: (event: RelayServerEvent) => boolean): Promise<readonly RelayServerEvent[]> => {
      const event = await next();
      return match(event) ? [event] : [event, ...(await until(match))];
    };
    socket.addEventListener("error", () => fail(new Error("websocket did not open")));
    socket.addEventListener("open", () => done({ socket, closed, next, until }));
  });

const mutate = (port: number, token: string, mutation: StoreMutation): Promise<Response> =>
  fetch(`http://${LOOPBACK}:${port}${RELAY_ROUTES.storeMutate.path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(mutation),
  });

const callTool = async (port: number, token: string, name: string, args: object): Promise<string> => {
  const response = await fetch(`http://${LOOPBACK}:${port}${RELAY.mcpPath}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const reply = await response.json();
  return String(reply.result?.content?.[0]?.text ?? "");
};

const waitForMode = async (port: number, token: string, mode: PresenceMode, left: number = MODE_CHECKS): Promise<void> => {
  const status = JSON.parse(await callTool(port, token, "get_status", {}));
  if (status.mode === mode) return;
  if (left <= 1) throw new Error(`presence did not become ${mode}`);
  await waitForMode(port, token, mode, left - 1);
};

const observeStoreChange = async (port: number, token: string): Promise<readonly string[]> => {
  const events = await openEvents(port, token);
  const hello = await events.next();
  await mutate(port, token, { op: "todo.add", title: "boot", memo: "" });
  const seen = await events.until((event) => event.type === "store-changed");
  return [hello.type, ...seen.map((event) => event.type).filter((type) => type === "store-changed")];
};

const observeAttention = async (port: number, clientToken: string, mcpToken: string, mode: PresenceMode): Promise<readonly string[]> => {
  const events = await openEvents(port, clientToken);
  await events.next();
  events.socket.send(JSON.stringify({ type: "presence", mode }));
  await waitForMode(port, mcpToken, mode);
  await callTool(port, mcpToken, "notify", { kind: "needs-you", title: "needs you", body: null, itemNumber: null, speak: false });
  const marker = `marker-${mode}`;
  await mutate(port, clientToken, { op: "todo.add", title: marker, memo: "" });
  const seen = await events.until((event) => event.type === "store-changed" && event.store.todos.some((todo) => todo.title === marker));
  events.socket.close();
  await events.closed;
  return seen.map((event) => event.type);
};

describe("relay boot", () => {
  it(
    "ti-relay-boot: 起動すると /health が 200、client-token が 0600、hello と store-changed が届き、SIGTERM で 5 秒以内に終了コード 0",
    async () => {
      const relay = await startRelay();

      const ready = await relay.ready;
      const health = await fetchHealth(relay.port);
      const tokenMode = await stat(join(relay.dataDir, RELAY.clientTokenFile)).then(
        (info) => info.mode & 0o777,
        () => null,
      );
      const events = await observeStoreChange(relay.port, await readToken(relay.dataDir, RELAY.clientTokenFile)).catch(() => []);
      relay.signal("SIGTERM");
      const exit = await withinLimit(relay.exited, SHUTDOWN_LIMIT_MS);

      expect({ ready, health, tokenMode, events, exitCode: exit?.code ?? null }).toEqual({
        ready: true,
        health: { status: 200, body: { ok: true }, nonce: null },
        tokenMode: 0o600,
        events: ["hello", "store-changed"],
        exitCode: 0,
      });
    },
    PROCESS_TEST_TIMEOUT_MS,
  );

  it(
    "ti-relay-sidecar-health: RELAY_ENV.sidecarNonce が在ると、/health の 200 の応答のヘッダ x-camerin-sidecar-nonce にその値が入り、本文は { ok: true } のまま",
    async () => {
      const relay = await startRelay({ [RELAY_ENV.sidecarNonce]: SIDECAR_NONCE }, null, "pipe");

      const ready = await relay.ready;
      const health = await fetchHealth(relay.port);

      expect({ ready, health }).toEqual({ ready: true, health: { status: 200, body: { ok: true }, nonce: SIDECAR_NONCE } });
    },
    PROCESS_TEST_TIMEOUT_MS,
  );

  it(
    "ti-relay-sidecar-stdin: RELAY_ENV.sidecarNonce が在ると、標準入力が閉じたら 5 秒以内に終了コード 0 で終わる",
    async () => {
      const relay = await startRelay({ [RELAY_ENV.sidecarNonce]: SIDECAR_NONCE }, null, "pipe");

      const ready = await relay.ready;
      relay.closeStdin();
      const exit = await withinLimit(relay.exited, SHUTDOWN_LIMIT_MS);

      expect({ ready, exitCode: exit?.code ?? null }).toEqual({ ready: true, exitCode: 0 });
    },
    PROCESS_TEST_TIMEOUT_MS,
  );

  it(
    "ti-relay-config-fail: CAMERIN_DATA_DIR が無いと終了コード 1、標準エラーは relay-config-data-dir の 1 行だけで、ポートを待ち受けない",
    async () => {
      const relay = await startRelay({ [RELAY_ENV.dataDir]: undefined });

      const exit = await relay.exited;
      const listening = await canConnect(relay.port);

      expect({ exitCode: exit.code, stderr: relay.stderr().trim(), listening }).toEqual({
        exitCode: 1,
        stderr: "relay-config-data-dir",
        listening: false,
      });
    },
    PROCESS_TEST_TIMEOUT_MS,
  );
});

describe("relay attention", () => {
  it(
    "ti-relay-attention: WebSocket が 1 本で hidden の時は MCP の notify（needs-you）で attention が届き、manual の時は届かない",
    async () => {
      const relay = await startRelay({}, MCP_ENABLED_STORE);
      await relay.ready;
      const clientToken = await readToken(relay.dataDir, RELAY.clientTokenFile);
      const mcpToken = await readToken(relay.dataDir, MCP.tokenFile);

      const hidden = await observeAttention(relay.port, clientToken, mcpToken, "hidden").catch(() => []);
      const manual = await observeAttention(relay.port, clientToken, mcpToken, "manual").catch(() => []);

      expect(hidden).toContain("attention");
      expect(manual).toContain("store-changed");
      expect(manual).not.toContain("attention");
    },
    PROCESS_TEST_TIMEOUT_MS,
  );
});
