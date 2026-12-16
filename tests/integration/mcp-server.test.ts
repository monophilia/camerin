import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { request } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { describe, expect, it, onTestFinished } from "vitest";
import { MCP, MCP_TOOLS, ORCA_LINK, TTS } from "../../src/contract/types";
import type { LogFields, Logger, McpToolFailure, McpToolName, McpToolOutputs, Result } from "../../src/contract/types";
import { createMcpHandler, createMcpHttpServer } from "../../src/main/adapters/mcp-server";
import { loadOrCreateToken, regenerateToken, tokenMatches } from "../../src/main/adapters/mcp-token";
import { observeFileSyncs } from "../helpers/file-sync";

type Handlers = Parameters<typeof createMcpHttpServer>[0]["handlers"];
type Limits = Parameters<typeof createMcpHttpServer>[0]["limits"];
type Calls = { handler: number; authorized: number };
type LogRecord = { readonly level: "info" | "error"; readonly event: string; readonly fields: LogFields };

const SECRET_BODY = "秘密の本文";
const MINUTE_MS = 60000;
const DEFAULT_LIMITS: Limits = { maxCallsPerMinute: MCP.maxCallsPerMinute, maxBodyBytes: MCP.maxBodyBytes };

const RESULTS: { readonly [K in McpToolName]: McpToolOutputs[K] } = {
  heartbeat: { pendingOutbox: 0, openQuestions: 0, heartbeatHintMs: ORCA_LINK.heartbeatHintMs },
  get_status: { mode: "manual", link: "connected", openSchedule: 0, pendingOutbox: 0, openQuestions: 0, queuedLines: 0 },
  speak: { outcome: "played" },
  add_news: { id: "n1" },
  upsert_schedule: { id: "s1" },
  sync_items: { count: 0 },
  upsert_item: { number: 1 },
  close_item: { number: 1 },
  sync_tasks: { count: 0 },
  upsert_task: { id: "t1" },
  notify: { id: "no1" },
  ask_question: { id: "q1" },
  cancel_question: { id: "q1" },
  sync_chats: { count: 0 },
  post_chat_message: { id: "m1" },
  pull_outbox: { entries: [] },
  ack_outbox: { acked: 0 },
};

const counted =
  <K extends McpToolName>(calls: Calls, name: K) =>
  async (): Promise<Result<McpToolOutputs[K], McpToolFailure>> => {
    calls.handler += 1;
    return { ok: true, value: RESULTS[name] };
  };

const makeHandlers = (calls: Calls): Handlers => ({
  heartbeat: counted(calls, "heartbeat"),
  get_status: counted(calls, "get_status"),
  speak: counted(calls, "speak"),
  add_news: counted(calls, "add_news"),
  upsert_schedule: counted(calls, "upsert_schedule"),
  sync_items: counted(calls, "sync_items"),
  upsert_item: counted(calls, "upsert_item"),
  close_item: counted(calls, "close_item"),
  sync_tasks: counted(calls, "sync_tasks"),
  upsert_task: counted(calls, "upsert_task"),
  notify: counted(calls, "notify"),
  ask_question: counted(calls, "ask_question"),
  cancel_question: counted(calls, "cancel_question"),
  sync_chats: counted(calls, "sync_chats"),
  post_chat_message: counted(calls, "post_chat_message"),
  pull_outbox: counted(calls, "pull_outbox"),
  ack_outbox: counted(calls, "ack_outbox"),
});

const makeDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "character-room-mcp-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
};

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, MCP.host, () => {
      const address = probe.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });

const makeLogger = (): { readonly logger: Logger; readonly logged: LogRecord[] } => {
  const logged: LogRecord[] = [];
  return {
    logged,
    logger: {
      info: (event, fields) => {
        logged.push({ level: "info", event, fields });
      },
      error: (event, fields) => {
        logged.push({ level: "error", event, fields });
      },
    },
  };
};

type StartOptions = { readonly limits?: Limits; readonly handlers?: Partial<Handlers> };

const makeServer = (options: StartOptions = {}) => {
  const token = `token-${randomUUID()}`;
  const calls: Calls = { handler: 0, authorized: 0 };
  const clock = { current: 0 };
  const { logger, logged } = makeLogger();
  const server = createMcpHttpServer({
    token: () => token,
    handlers: { ...makeHandlers(calls), ...options.handlers },
    onAuthorized: () => {
      calls.authorized += 1;
    },
    clock: { now: () => clock.current },
    logger,
    limits: options.limits ?? DEFAULT_LIMITS,
  });
  onTestFinished(() => server.stop());
  return { token, calls, clock, logged, server };
};

const startServer = async (options: StartOptions = {}) => {
  const port = await freePort();
  const made = makeServer(options);
  expect(await made.server.start(port)).toEqual({ ok: true, value: true });
  return { ...made, port };
};

const rpc = (method: string, params: object): string => JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
const toolCall = (name: string, args: object): string => rpc("tools/call", { name, arguments: args });
const HEARTBEAT_CALL = toolCall("heartbeat", {});
const heartbeatBatch = (count: number): string =>
  JSON.stringify(
    Array.from({ length: count }, (_, index) => ({
      jsonrpc: "2.0",
      id: index + 1,
      method: "tools/call",
      params: { name: "heartbeat", arguments: {} },
    })),
  );

const mcpHeaders = (authorization?: string): Record<string, string> => ({
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
  ...(authorization === undefined ? {} : { authorization }),
});

const post = async (port: number, body: string, authorization?: string, path: string = MCP.path) => {
  const response = await fetch(`http://${MCP.host}:${port}${path}`, { method: "POST", headers: mcpHeaders(authorization), body });
  return { status: response.status, text: await response.text() };
};

const postWithHost = (port: number, host: string, body: string, authorization: string): Promise<number> =>
  new Promise((resolve, reject) => {
    const outgoing = request({ host: MCP.host, port, path: MCP.path, method: "POST", headers: { ...mcpHeaders(authorization), host } }, (response) => {
      response.resume();
      response.on("end", () => resolve(response.statusCode ?? 0));
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });

const postChunked = (port: number, chunks: readonly string[], authorization: string): Promise<number> =>
  new Promise((resolve, reject) => {
    const outgoing = request({ host: MCP.host, port, path: MCP.path, method: "POST", headers: mcpHeaders(authorization) }, (response) => {
      response.resume();
      response.on("end", () => resolve(response.statusCode ?? 0));
    });
    outgoing.on("error", reject);
    for (const chunk of chunks) outgoing.write(chunk);
    outgoing.end();
  });

const connectClient = async (port: number, token: string): Promise<Client> => {
  const client = new Client({ name: "mcp-server-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`http://${MCP.host}:${port}${MCP.path}`), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  onTestFinished(() => client.close());
  return client;
};

type ToolReply = { readonly isError?: boolean; readonly content?: readonly { readonly text?: string }[] };

const textOf = (result: ToolReply | null): string => result?.content?.[0]?.text ?? "";

const parseReply = (text: string): ToolReply | null => {
  try {
    return JSON.parse(text).result ?? null;
  } catch {
    return null;
  }
};

const callTool = async (port: number, token: string, name: string, args: object): Promise<ToolReply | null> =>
  parseReply((await post(port, toolCall(name, args), `Bearer ${token}`)).text);

describe("mcp-token", () => {
  it("ts-mcp-token: トークンはモード 0600 で作られ、同じ値は照合を通り、違う値は通らない", async () => {
    const dir = await makeDir();
    const token = await loadOrCreateToken(dir, MCP.tokenFile);
    const mode = (await stat(join(dir, MCP.tokenFile))).mode & 0o777;

    expect([mode, tokenMatches(`Bearer ${token}`, token), tokenMatches("Bearer wrong", token), tokenMatches(undefined, token)]).toEqual([
      0o600,
      true,
      false,
      false,
    ]);
    expect(tokenMatches(token, token)).toBe(false);
  });

  it("ts-mcp-token: 保存済みのトークンは読み戻され、作り直すと新しい値がモード 0600 で保存される", async () => {
    const dir = await makeDir();
    const first = await loadOrCreateToken(dir, MCP.tokenFile);
    const again = await loadOrCreateToken(dir, MCP.tokenFile);
    const regenerated = await regenerateToken(dir, MCP.tokenFile);
    const file = join(dir, MCP.tokenFile);

    expect([again, regenerated === first, (await readFile(file, "utf8")).trim()]).toEqual([first, false, regenerated]);
    expect([(await stat(file)).mode & 0o777, await loadOrCreateToken(dir, MCP.tokenFile)]).toEqual([0o600, regenerated]);
  });
});

describe("mcp-token durable", () => {
  it.each([
    { name: "初回の作成", write: (dir: string) => loadOrCreateToken(dir, MCP.tokenFile) },
    { name: "作り直し", write: (dir: string) => regenerateToken(dir, MCP.tokenFile) },
  ])("ts-mcp-token-durable: トークンの書き込み（$name）は、一時ファイルを同期（fsync）してからトークンのファイルへ置き換える", async ({ write }) => {
    const dir = await makeDir();
    const listings = await observeFileSyncs(dir);

    const token = await write(dir);

    expect(listings).toHaveLength(1);
    expect(listings[0]?.some((name) => name.startsWith(`${MCP.tokenFile}.`) && name.endsWith(".tmp"))).toBe(true);
    expect(listings[0]).not.toContain(MCP.tokenFile);
    expect((await readFile(join(dir, MCP.tokenFile), "utf8")).trim()).toBe(token);
    expect(await readdir(dir)).toEqual([MCP.tokenFile]);
  });
});

describe("createMcpHttpServer", () => {
  it("ts-mcp-unauthorized: トークンなしと誤ったトークンは同じ 401 で、ツールも接続の通知も呼ばれない", async () => {
    const { port, calls } = await startServer();

    const noToken = await post(port, HEARTBEAT_CALL);
    const wrongToken = await post(port, HEARTBEAT_CALL, "Bearer wrong");
    const handlerCalls = calls.handler;
    const authorizedCalls = calls.authorized;

    expect([noToken.status, noToken.text, handlerCalls, authorizedCalls]).toEqual([401, wrongToken.text, 0, 0]);
    expect(wrongToken.status).toBe(401);
  });

  it("ts-mcp-rate: 1 分あたりの上限を 2 にすると、3 回目は 429 でツールを実行しない。1 分たつと通る", async () => {
    const { port, token, calls, clock } = await startServer({ limits: { ...DEFAULT_LIMITS, maxCallsPerMinute: 2 } });
    const auth = `Bearer ${token}`;

    await post(port, HEARTBEAT_CALL, auth);
    await post(port, HEARTBEAT_CALL, auth);
    const third = await post(port, HEARTBEAT_CALL, auth);
    const handlerCalls = calls.handler;
    clock.current += MINUTE_MS;
    const afterMinute = await post(port, HEARTBEAT_CALL, auth);

    expect([third.status, handlerCalls]).toEqual([429, 2]);
    expect([afterMinute.status, calls.handler]).toEqual([200, 3]);
  });

  it("ts-mcp-rate: 上限を 2 にすると、3 件の batch は全体が 429 で、ツールを 1 件も実行しない", async () => {
    const { port, token, calls } = await startServer({ limits: { ...DEFAULT_LIMITS, maxCallsPerMinute: 2 } });

    const response = await post(port, heartbeatBatch(3), `Bearer ${token}`);

    expect([response.status, calls.handler]).toEqual([429, 0]);
  });

  it("ts-mcp-rate: 上限を 2 にすると、2 件の batch は全件が実行され、枠を使い切った後の単発は 429 になる", async () => {
    const { port, token, calls } = await startServer({ limits: { ...DEFAULT_LIMITS, maxCallsPerMinute: 2 } });
    const auth = `Bearer ${token}`;

    const batch = await post(port, heartbeatBatch(2), auth);
    const batchHandlerCalls = calls.handler;
    const single = await post(port, HEARTBEAT_CALL, auth);

    expect([batch.status, batchHandlerCalls, JSON.parse(batch.text).length]).toEqual([200, 2, 2]);
    expect([single.status, calls.handler]).toEqual([429, 2]);
  });

  it("ts-mcp-rate: batch が残りの枠を超えて 429 になった後も、枠は消費されず、残りの枠の範囲の呼び出しは通る", async () => {
    const { port, token, calls } = await startServer({ limits: { ...DEFAULT_LIMITS, maxCallsPerMinute: 2 } });
    const auth = `Bearer ${token}`;

    await post(port, HEARTBEAT_CALL, auth);
    const overBatch = await post(port, heartbeatBatch(2), auth);
    const single = await post(port, HEARTBEAT_CALL, auth);

    expect([overBatch.status, single.status, calls.handler]).toEqual([429, 200, 2]);
  });

  it("ts-mcp-body: 本文が上限を超えると 413 でツールを実行しない", async () => {
    const { port, token, calls, logged } = await startServer({ limits: { ...DEFAULT_LIMITS, maxBodyBytes: 256 } });
    const oversized = toolCall("heartbeat", { padding: "x".repeat(512) });

    const response = await post(port, oversized, `Bearer ${token}`);
    const handlerCalls = calls.handler;
    const within = await post(port, HEARTBEAT_CALL, `Bearer ${token}`);

    expect([response.status, handlerCalls]).toEqual([413, 0]);
    expect(within.status).toBe(200);
    expect(JSON.parse(response.text).error.code).toBe(-32000);
    expect(logged.filter((record) => record.event === "mcp-rejected" && record.fields.code === "mcp-body-too-large")).toHaveLength(1);
  });

  it("ts-mcp-body: Content-Length の無い分割送信でも、本文が上限を超えると 413 でツールを実行しない", async () => {
    const { port, token, calls } = await startServer({ limits: { ...DEFAULT_LIMITS, maxBodyBytes: 256 } });
    const oversized = toolCall("heartbeat", { padding: "x".repeat(512) });

    const status = await postChunked(port, [oversized.slice(0, 200), oversized.slice(200, 400), oversized.slice(400)], `Bearer ${token}`);

    expect([status, calls.handler]).toEqual([413, 0]);
  });

  it("ts-mcp-body: JSON として読めない本文は 400 でツールを実行しない", async () => {
    const { port, token, calls } = await startServer();

    const response = await post(port, "{ not json", `Bearer ${token}`);

    expect([response.status, calls.handler]).toEqual([400, 0]);
    expect(JSON.parse(response.text).error.code).toBe(-32700);
  });

  it("ts-mcp-port: 使用中のポートでの開始は mcp-port-in-use", async () => {
    const { port } = await startServer();
    const { server: second } = makeServer();

    expect(await second.start(port)).toEqual({ ok: false, code: "mcp-port-in-use" });
  });

  it("ts-mcp-host: Host がローカル以外の要求は 403、/mcp 以外のパスは 404", async () => {
    const { port, token } = await startServer();
    const auth = `Bearer ${token}`;

    const badHost = await postWithHost(port, `evil.example:${port}`, HEARTBEAT_CALL, auth);
    const badPath = await post(port, HEARTBEAT_CALL, auth, "/other");
    const localhost = await postWithHost(port, `localhost:${port}`, HEARTBEAT_CALL, auth);

    const getRequest = await fetch(`http://${MCP.host}:${port}${MCP.path}`, { method: "GET", headers: mcpHeaders(auth) });

    expect([badHost, badPath.status]).toEqual([403, 404]);
    expect([localhost, getRequest.status]).toEqual([200, 405]);
  });

  it("ts-mcp-schema: speak の 400 文字は通り、401 文字は isError でツールを実行しない", async () => {
    const { port, token, calls } = await startServer();

    const ok = await callTool(port, token, "speak", { text: "あ".repeat(TTS.maxTextChars), expression: "happy" });
    const tooLong = await callTool(port, token, "speak", { text: "あ".repeat(TTS.maxTextChars + 1), expression: "happy" });
    const speakCalls = calls.handler;

    expect([ok?.isError ?? false, tooLong?.isError, speakCalls]).toEqual([false, true, 1]);
  });

  it("ts-mcp-failure-shape: ツールの失敗は isError で、本文は失敗コードの JSON", async () => {
    const { port, token } = await startServer({ handlers: { close_item: async () => ({ ok: false, code: "store-not-found" }) } });

    const result = await callTool(port, token, "close_item", { number: 1, status: "done" });
    const text = textOf(result);

    expect([result?.isError, text === "" ? null : JSON.parse(text)]).toEqual([true, { code: "store-not-found" }]);
  });

  it("ts-mcp-log-secret: 認証の成功と失敗の後のログ全体に、トークンも要求の本文も含まれない", async () => {
    const { port, token, logged } = await startServer();
    const speak = toolCall("speak", { text: SECRET_BODY, expression: "neutral" });

    const accepted = await post(port, speak, `Bearer ${token}`);
    const rejected = await post(port, speak, "Bearer wrong");
    const serialized = JSON.stringify(logged);

    expect([accepted.status, rejected.status]).toEqual([200, 401]);
    expect([serialized.includes(token), serialized.includes(SECRET_BODY), logged.length > 0]).toEqual([false, false, true]);
  });

  it("ts-mcp-roundtrip: SDK のクライアントから 17 個のツールが見え、呼び出しの結果が JSON で返り、接続の通知が呼ばれる", async () => {
    const { port, token, calls } = await startServer();
    const client = await connectClient(port, token);

    const { tools } = await client.listTools();
    const result = await client.callTool({ name: "heartbeat", arguments: {} });
    const content = "content" in result && Array.isArray(result.content) ? result.content : [];
    const text = typeof content[0]?.text === "string" ? content[0].text : "";

    expect([tools.length, JSON.parse(text), calls.authorized > 0]).toEqual([
      17,
      { pendingOutbox: 0, openQuestions: 0, heartbeatHintMs: ORCA_LINK.heartbeatHintMs },
      true,
    ]);
  });

  it("tm-mcp-17: MCP のサーバーの tools/list が返すツールは MCP_TOOLS の 17 個で、reply_request が無く、speak・notify・add_news が在る", async () => {
    const { port, token } = await startServer();
    const client = await connectClient(port, token);

    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name);

    expect({
      count: names.length,
      reply: names.includes("reply_request"),
      kept: ["speak", "notify", "add_news"].filter((name) => !names.includes(name)),
    }).toEqual({ count: 17, reply: false, kept: [] });
    expect(names.toSorted()).toEqual([...MCP_TOOLS].toSorted());
  });

  it("ts-mcp-descriptions: tools/list の 17 個のツールすべてに、空でない description が付く", async () => {
    const { port, token } = await startServer();
    const client = await connectClient(port, token);

    const { tools } = await client.listTools();
    const withoutDescription = MCP_TOOLS.filter((name) => (tools.find((tool) => tool.name === name)?.description ?? "").length < 1);

    expect(withoutDescription).toEqual([]);
  });

  it("ts-mcp-pull-limit: pull_outbox の limit が 0 と MCP.pullOutboxMax + 1 の呼び出しは、入力の誤りとして失敗し、ツールの手順を呼ばない", async () => {
    const { port, token, calls } = await startServer();

    const zero = await callTool(port, token, "pull_outbox", { limit: 0 });
    const over = await callTool(port, token, "pull_outbox", { limit: MCP.pullOutboxMax + 1 });
    const handlerCalls = calls.handler;
    const lowest = await callTool(port, token, "pull_outbox", { limit: 1 });
    const highest = await callTool(port, token, "pull_outbox", { limit: MCP.pullOutboxMax });

    expect([zero?.isError, over?.isError, handlerCalls]).toEqual([true, true, 0]);
    expect([lowest?.isError ?? false, highest?.isError ?? false, calls.handler]).toEqual([false, false, 2]);
  });
});

describe("createMcpHandler", () => {
  const handlerHeaders = { "content-type": "application/json", accept: "application/json, text/event-stream" };

  const makeHandler = (limits: Limits = DEFAULT_LIMITS) => {
    const calls: Calls = { handler: 0, authorized: 0 };
    const clock = { current: 0 };
    const handler = createMcpHandler({
      handlers: makeHandlers(calls),
      onAuthorized: () => {
        calls.authorized += 1;
      },
      clock: { now: () => clock.current },
      logger: makeLogger().logger,
      limits,
    });
    return { handler, calls, clock };
  };

  const send = (handler: (request: Request) => Promise<Response>, body: string, method: string = "POST") =>
    handler(new Request(`http://${MCP.host}${MCP.path}`, { method, headers: handlerHeaders, ...(method === "POST" ? { body } : {}) }));

  it("tr-mcp-tools: initialize の後の tools/list は MCP_TOOLS の 17 個を空でない説明文つきで返し、tools/call の heartbeat が成功する", async () => {
    const { handler, calls } = makeHandler();

    const init = await send(handler, rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "1" } }));
    const list = await send(handler, rpc("tools/list", {}));
    const tools: { name: string; description?: string }[] = (await list.json()).result.tools;
    const beat = await send(handler, HEARTBEAT_CALL);

    expect([init.status, list.status, beat.status]).toEqual([200, 200, 200]);
    expect(tools.map((tool) => tool.name).toSorted()).toEqual([...MCP_TOOLS].toSorted());
    expect(tools.filter((tool) => (tool.description ?? "").length < 1)).toEqual([]);
    expect(JSON.parse((await beat.json()).result.content[0].text)).toEqual(RESULTS.heartbeat);
    expect([calls.handler, calls.authorized]).toEqual([1, 3]);
  });

  it("tr-mcp-limits: 60 秒の窓で上限の回数目は通り次は 429 でツールを呼ばない。batch は要素の数で数える", async () => {
    const { handler, calls, clock } = makeHandler({ ...DEFAULT_LIMITS, maxCallsPerMinute: 4 });

    const first = await send(handler, HEARTBEAT_CALL);
    const batch = await send(handler, heartbeatBatch(3));
    const over = await send(handler, HEARTBEAT_CALL);
    const handlerCalls = calls.handler;
    clock.current += MINUTE_MS;
    const afterWindow = await send(handler, HEARTBEAT_CALL);

    expect([first.status, batch.status, over.status, handlerCalls, afterWindow.status]).toEqual([200, 200, 429, 4, 200]);
  });

  it("tr-mcp-limits: 本文が上限ちょうどなら 413 にならず、1 バイト超えると 413 の JSON-RPC error で、GET は 405", async () => {
    const limits = { ...DEFAULT_LIMITS, maxBodyBytes: 256 };
    const { handler, calls } = makeHandler(limits);
    const padded = (size: number): string => {
      const base = toolCall("heartbeat", { padding: "" });
      return toolCall("heartbeat", { padding: "x".repeat(size - base.length) });
    };

    const exact = await send(handler, padded(256));
    const over = await send(handler, padded(257));
    const get = await send(handler, "", "GET");

    expect(exact.status).not.toBe(413);
    expect([over.status, (await over.json()).error.code, get.status]).toEqual([413, -32000, 405]);
    expect(calls.handler).toBe(1);
  });
});
