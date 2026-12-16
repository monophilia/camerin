import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  CHAT_STATES,
  CLOSED_ITEM_STATUSES,
  EXPRESSIONS,
  FIELD_CHAR_LIMITS,
  ITEM_STATUSES,
  MCP,
  NOTICE_KINDS,
  ORCA_LINK,
  STORE_LIMITS,
  TASK_STATES,
  TTS,
} from "../../contract/types";
import type { Clock, Logger, McpFailure, McpToolFailure, McpToolInputs, McpToolName, McpToolOutputs, Result } from "../../contract/types";
import { APP_DISPLAY_NAME } from "../../shared/app-identity";
import { tokenMatches } from "./mcp-token";

export type McpHandlerDeps = {
  handlers: Readonly<{ [K in McpToolName]: (input: McpToolInputs[K]) => Promise<Result<McpToolOutputs[K], McpToolFailure>> }>;
  onAuthorized: () => void;
  clock: Clock;
  logger: Logger;
  limits: { maxCallsPerMinute: number; maxBodyBytes: number };
};

type McpHttpServerDeps = McpHandlerDeps & { token(): string };

type McpHttpServer = { start(port: number): Promise<Result<true, "mcp-port-in-use">>; stop(): Promise<void> };

type ParsedBody = Parameters<StreamableHTTPServerTransport["handleRequest"]>[2];

type ToolRunner = <K extends McpToolName>(name: K) => (input: McpToolInputs[K]) => Promise<CallToolResult>;

type FieldName = keyof typeof FIELD_CHAR_LIMITS;

const SERVER_VERSION = "1.0.0";
const MINUTE_MS = 60000;
const JSON_HEADERS = { "content-type": "application/json" } as const;

const field = (name: FieldName) => z.string().max(FIELD_CHAR_LIMITS[name]);
const nullableField = (name: FieldName) => field(name).nullable();
const nullableNumber = z.number().nullable();

const orcaItem = z.object({
  number: z.number(),
  title: field("title"),
  description: field("description"),
  doneMeans: field("doneMeans"),
  status: z.enum(ITEM_STATUSES),
  chatId: nullableField("chatId"),
  updatedAt: field("updatedAt"),
});

const orcaTask = z.object({
  id: field("id"),
  title: field("title"),
  state: z.enum(TASK_STATES),
  itemNumber: nullableNumber,
  agent: nullableField("agent"),
  updatedAt: field("updatedAt"),
});

const orcaChat = z.object({
  id: field("id"),
  title: field("title"),
  state: z.enum(CHAT_STATES),
  isHome: z.boolean(),
  summary: nullableField("summary"),
  lastActivityAt: field("lastActivityAt"),
});

const questionOption = z.object({ label: field("label"), detail: nullableField("detail") });

const INPUT_SHAPES = {
  speak: { text: z.string().max(TTS.maxTextChars), expression: z.enum(EXPRESSIONS) },
  add_news: {
    title: field("title"),
    summary: nullableField("summary"),
    url: nullableField("url"),
    tag: field("tag"),
    reactionText: nullableField("reactionText"),
  },
  upsert_schedule: {
    id: nullableField("id"),
    date: field("date"),
    time: field("time"),
    title: field("title"),
    category: field("category"),
    done: z.boolean(),
  },
  sync_items: { items: z.array(orcaItem).max(STORE_LIMITS.items) },
  upsert_item: { item: orcaItem },
  close_item: { number: z.number(), status: z.enum(CLOSED_ITEM_STATUSES) },
  sync_tasks: { tasks: z.array(orcaTask).max(STORE_LIMITS.tasks) },
  upsert_task: { task: orcaTask },
  notify: {
    kind: z.enum(NOTICE_KINDS),
    title: field("title"),
    body: nullableField("body"),
    itemNumber: nullableNumber,
    speak: z.boolean(),
  },
  ask_question: {
    id: field("id"),
    itemNumber: nullableNumber,
    text: field("text"),
    options: z.array(questionOption).max(STORE_LIMITS.questionOptions),
    recommended: nullableNumber,
    multi: z.boolean(),
    allowFreeText: z.boolean(),
  },
  cancel_question: { id: field("id") },
  sync_chats: { chats: z.array(orcaChat).max(STORE_LIMITS.chats) },
  post_chat_message: { chatId: field("chatId"), text: field("text") },
  pull_outbox: { limit: z.int().min(1).max(MCP.pullOutboxMax) },
  ack_outbox: { ids: z.array(field("ids")).max(STORE_LIMITS.outbox) },
};

const rejectAtLimit = (limit: number): string =>
  `件数が上限（${limit} 件）に達している時の追加は store-limit-exceeded で失敗し、保存データを変えない（同じ ID の差し替えは追加に数えない）。`;

const dropOldestAtLimit = (limit: number): string => `件数が上限（${limit} 件）を超える分は、古いものから捨てる。`;

const SPEAK_WHEN_MANUAL =
  "在席が manual の時だけ直ちに話させ、それ以外は待ち行列に積み、在席が manual で接続中になった時に古い順に話させる";

const TOOL_DESCRIPTIONS: Readonly<Record<McpToolName, string>> = {
  heartbeat: `回収待ちの件数 pendingOutbox、未回答の質問の件数 openQuestions、heartbeatHintMs を返す。認証を通った呼び出しはどのツールでも最後の呼び出しの時刻を更新し、そこからの経過が ${ORCA_LINK.ttlMs} ms を過ぎると未接続になる。`,
  get_status:
    "アプリの状態として、在席の mode、接続の link、完了していない予定の件数 openSchedule、回収待ちの件数 pendingOutbox、未回答の質問の件数 openQuestions、待ち行列のセリフの件数 queuedLines を返す。",
  speak: `text を expression の表情でキャラクターに話させる（text は ${TTS.maxTextChars} 文字まで）。在席が manual の時だけ直ちに再生して outcome は played、それ以外は待ち行列に積んで outcome は queued になり、在席が manual で接続中になった時に古い順に再生する。待ち行列は ${MCP.injectedQueueMax} 件までで、満杯なら mcp-queue-full で失敗し、${MCP.injectedTtlMs} ms を過ぎたセリフは捨てられる。`,
  add_news: `ニュースを 1 件、source が injected のニュースとして足し、戻りにそのニュースの id を返す。${dropOldestAtLimit(STORE_LIMITS.news)}`,
  upsert_schedule: `予定を 1 件足すか差し替える。id が null なら新しい予定として足し、在る id なら差し替えて、戻りにその予定の id を返す。${rejectAtLimit(STORE_LIMITS.schedule)}`,
  sync_items: `item の全件を、渡した items で置き換え、戻りに件数 count を返す（items は ${STORE_LIMITS.items} 件まで）。開いている item の並びは needs-you・in-progress・waiting・planned の順、同じ状態では updatedAt の新しい順になる。`,
  upsert_item: `item を番号で 1 件差し替えるか、無ければ足し、戻りにその number を返す。${rejectAtLimit(STORE_LIMITS.items)}開いている item の並びは needs-you・in-progress・waiting・planned の順、同じ状態では updatedAt の新しい順になる。`,
  close_item: "番号 number の item の状態を status（done か canceled）にし、その item の番号を持つ質問すべてを保存データから取り除く。無い item は store-not-found で失敗する。戻りは number。",
  sync_tasks: `タスクの全件を、渡した tasks で置き換え、戻りに件数 count を返す（tasks は ${STORE_LIMITS.tasks} 件まで）。`,
  upsert_task: `タスクを id で 1 件差し替えるか、無ければ足し、戻りにその id を返す。${rejectAtLimit(STORE_LIMITS.tasks)}`,
  notify: `通知を未読で足し、戻りにその通知の id を返す。speak が true なら通知のセリフも話させる（${SPEAK_WHEN_MANUAL}）。${dropOldestAtLimit(STORE_LIMITS.notices)}`,
  ask_question: `ユーザーへの質問を、同じ id の質問は置き換えて未回答に戻す形で出す（askedAt は出し直した時刻、options が 0 件なら allowFreeText は true、recommended は options の添字）。${rejectAtLimit(STORE_LIMITS.questions)}ユーザーの回答は、pull_outbox が返す kind が answer のエントリ（questionId・askedAt・selected・freeText）で届く。`,
  cancel_question: "id の質問を取り下げ、回答済みか未回答かにかかわらず保存データから取り除く。無い質問は store-not-found で失敗する。戻りは id。",
  sync_chats: `チャットの全件を、渡した chats で置き換え、戻りに件数 count を返す（chats は ${STORE_LIMITS.chats} 件まで）。新しい chats に無い chatId のメッセージは取り除かれ、isHome が true のチャットが 2 件以上なら store-invalid-input で失敗する。`,
  post_chat_message: `在るチャット chatId に、bot のメッセージとして text を足し、戻りにそのメッセージの id を返す。無いチャットは store-not-found で失敗する。メッセージは chatId ごとに ${STORE_LIMITS.messagesPerChat} 件までで、超える分は古いものから捨てる。足した後にチャットの返信のセリフを話させる（${SPEAK_WHEN_MANUAL}）。`,
  pull_outbox: `回収待ちのエントリ（kind は answer・message）を古い順に limit 件（1 以上 ${MCP.pullOutboxMax} 以下）まで返し、返した queued のエントリを pulled にする。ack_outbox で acked にするまで、同じエントリが何度でも返る。answer のエントリの askedAt は回答した時の質問の askedAt で、受領は、id が questionId と同じでこの askedAt に一致する質問にだけ当たる。`,
  ack_outbox: `pull_outbox で受け取ったエントリのうち、ids（${STORE_LIMITS.outbox} 件まで）で渡した id のものを受領して acked にし、戻りの acked は queued か pulled から acked になった件数になる。answer のエントリの受領は、id が questionId と同じで askedAt がエントリの askedAt と同じ質問にだけ当たり（回答済みの質問は取り除かれ、未回答の質問は変わらない）。対象の質問が無い受領は、エントリを acked にするだけ。`,
};

const registerTools = (server: McpServer, run: ToolRunner): void => {
  server.registerTool("heartbeat", { description: TOOL_DESCRIPTIONS.heartbeat }, () => run("heartbeat")({}));
  server.registerTool("get_status", { description: TOOL_DESCRIPTIONS.get_status }, () => run("get_status")({}));
  server.registerTool("speak", { description: TOOL_DESCRIPTIONS.speak, inputSchema: INPUT_SHAPES.speak }, run("speak"));
  server.registerTool("add_news", { description: TOOL_DESCRIPTIONS.add_news, inputSchema: INPUT_SHAPES.add_news }, run("add_news"));
  server.registerTool(
    "upsert_schedule",
    { description: TOOL_DESCRIPTIONS.upsert_schedule, inputSchema: INPUT_SHAPES.upsert_schedule },
    run("upsert_schedule"),
  );
  server.registerTool("sync_items", { description: TOOL_DESCRIPTIONS.sync_items, inputSchema: INPUT_SHAPES.sync_items }, run("sync_items"));
  server.registerTool("upsert_item", { description: TOOL_DESCRIPTIONS.upsert_item, inputSchema: INPUT_SHAPES.upsert_item }, run("upsert_item"));
  server.registerTool("close_item", { description: TOOL_DESCRIPTIONS.close_item, inputSchema: INPUT_SHAPES.close_item }, run("close_item"));
  server.registerTool("sync_tasks", { description: TOOL_DESCRIPTIONS.sync_tasks, inputSchema: INPUT_SHAPES.sync_tasks }, run("sync_tasks"));
  server.registerTool("upsert_task", { description: TOOL_DESCRIPTIONS.upsert_task, inputSchema: INPUT_SHAPES.upsert_task }, run("upsert_task"));
  server.registerTool("notify", { description: TOOL_DESCRIPTIONS.notify, inputSchema: INPUT_SHAPES.notify }, run("notify"));
  server.registerTool(
    "ask_question",
    { description: TOOL_DESCRIPTIONS.ask_question, inputSchema: INPUT_SHAPES.ask_question },
    run("ask_question"),
  );
  server.registerTool(
    "cancel_question",
    { description: TOOL_DESCRIPTIONS.cancel_question, inputSchema: INPUT_SHAPES.cancel_question },
    run("cancel_question"),
  );
  server.registerTool("sync_chats", { description: TOOL_DESCRIPTIONS.sync_chats, inputSchema: INPUT_SHAPES.sync_chats }, run("sync_chats"));
  server.registerTool(
    "post_chat_message",
    { description: TOOL_DESCRIPTIONS.post_chat_message, inputSchema: INPUT_SHAPES.post_chat_message },
    run("post_chat_message"),
  );
  server.registerTool("pull_outbox", { description: TOOL_DESCRIPTIONS.pull_outbox, inputSchema: INPUT_SHAPES.pull_outbox }, run("pull_outbox"));
  server.registerTool("ack_outbox", { description: TOOL_DESCRIPTIONS.ack_outbox, inputSchema: INPUT_SHAPES.ack_outbox }, run("ack_outbox"));
};

const rejectEmpty = (res: ServerResponse, status: number, headers: Readonly<Record<string, string>> = {}): void => {
  res.writeHead(status, headers);
  res.end();
};

const rejectWith = (res: ServerResponse, status: number, code: McpFailure, headers: Readonly<Record<string, string>> = {}): void => {
  res.writeHead(status, { ...JSON_HEADERS, ...headers });
  res.end(JSON.stringify({ code }));
};

const boundPort = (address: AddressInfo | string | null): number => (typeof address === "object" && address !== null ? address.port : 0);

const tooLargeBody = (maxBytes: number): string =>
  JSON.stringify({
    jsonrpc: "2.0",
    error: { code: -32000, message: `Payload Too Large: Request body must not exceed ${maxBytes} bytes` },
    id: null,
  });

const rejectTooLarge = (res: ServerResponse, maxBytes: number): void => {
  res.writeHead(413, JSON_HEADERS);
  res.end(tooLargeBody(maxBytes));
};

type BodyRead = { readonly tooLarge: true } | { readonly tooLarge: false; readonly text: string };

const readBody = (req: IncomingMessage, maxBytes: number): Promise<BodyRead> =>
  new Promise((resolve, reject) => {
    if (Number(req.headers["content-length"]) > maxBytes) return resolve({ tooLarge: true });
    const chunks: Buffer[] = [];
    const received = { current: 0 };
    req.on("data", (chunk: Buffer) => {
      received.current += chunk.byteLength;
      if (received.current > maxBytes) return resolve({ tooLarge: true });
      chunks.push(chunk);
    });
    req.once("end", () => resolve({ tooLarge: false, text: new TextDecoder().decode(Buffer.concat(chunks)) }));
    req.once("error", reject);
    req.once("close", () => reject(new Error("request closed before the body ended")));
  });

const parseJson = (text: string) => {
  try {
    return { ok: true as const, value: JSON.parse(text) };
  } catch {
    return { ok: false as const };
  }
};

const callCount = (body: ReturnType<typeof parseJson>): number =>
  body.ok && Array.isArray(body.value) ? Math.max(1, body.value.length) : 1;

const createRateWindow = (deps: McpHandlerDeps): ((calls: number) => boolean) => {
  const recentCalls: { current: readonly number[] } = { current: [] };
  return (calls) => {
    const now = deps.clock.now();
    const recent = recentCalls.current.filter((at) => now - at < MINUTE_MS);
    const allowed = recent.length + calls <= deps.limits.maxCallsPerMinute;
    recentCalls.current = allowed ? [...recent, ...Array.from({ length: calls }, () => now)] : recent;
    return allowed;
  };
};

const createToolRunner =
  (deps: McpHandlerDeps): ToolRunner =>
  (name) =>
  async (input) => {
    deps.logger.info("mcp-tool-called", { tool: name });
    const result = await deps.handlers[name](input);
    if (result.ok) return { content: [{ type: "text", text: JSON.stringify(result.value) }] };
    deps.logger.error("mcp-tool-failed", { tool: name, code: result.code });
    return { isError: true, content: [{ type: "text", text: JSON.stringify({ code: result.code }) }] };
  };

const readWebBody = async (request: Request, maxBytes: number): Promise<BodyRead> => {
  if (Number(request.headers.get("content-length")) > maxBytes) return { tooLarge: true };
  const reader = request.body?.getReader();
  if (reader === undefined) return { tooLarge: false, text: "" };
  const chunks: Uint8Array[] = [];
  const received = { current: 0 };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received.current += value.byteLength;
    if (received.current > maxBytes) {
      await reader.cancel();
      return { tooLarge: true };
    }
    chunks.push(value);
  }
  return { tooLarge: false, text: new TextDecoder().decode(Buffer.concat(chunks)) };
};

const jsonResponse = (status: number, body: string, headers: Readonly<Record<string, string>> = {}): Response =>
  new Response(body, { status, headers: { ...JSON_HEADERS, ...headers } });

export const createMcpHandler = (deps: McpHandlerDeps): ((request: Request) => Promise<Response>) => {
  const withinRate = createRateWindow(deps);
  const runTool = createToolRunner(deps);

  return async (request) => {
    try {
      if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
      deps.onAuthorized();
      const read = await readWebBody(request, deps.limits.maxBodyBytes);
      if (read.tooLarge) {
        deps.logger.error("mcp-rejected", { code: "mcp-body-too-large" });
        return jsonResponse(413, tooLargeBody(deps.limits.maxBodyBytes));
      }
      const body = parseJson(read.text);
      if (!withinRate(callCount(body))) {
        deps.logger.error("mcp-rejected", { code: "mcp-rate-limited" });
        return jsonResponse(429, JSON.stringify({ code: "mcp-rate-limited" satisfies McpFailure }));
      }
      const server = new McpServer({ name: APP_DISPLAY_NAME, version: SERVER_VERSION });
      registerTools(server, runTool);
      const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
      await server.connect(transport);
      const response = await transport.handleRequest(request, { parsedBody: body.ok ? body.value : read.text });
      await server.close();
      return response;
    } catch {
      deps.logger.error("mcp-request-failed", {});
      return new Response(null, { status: 500 });
    }
  };
};

export const createMcpHttpServer = (deps: McpHttpServerDeps): McpHttpServer => {
  const withinRate = createRateWindow(deps);
  const runTool = createToolRunner(deps);

  const serveTools = async (req: IncomingMessage, res: ServerResponse, parsedBody: ParsedBody): Promise<void> => {
    const server = new McpServer({ name: APP_DISPLAY_NAME, version: SERVER_VERSION });
    registerTools(server, runTool);
    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
    res.on("close", () => {
      server.close().catch(() => undefined);
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, parsedBody);
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const port = boundPort(httpServer.address());
    try {
      if ((req.url ?? "").split("?")[0] !== MCP.path) return rejectEmpty(res, 404);
      if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) return rejectEmpty(res, 403);
      if (!tokenMatches(req.headers.authorization, deps.token())) {
        deps.logger.error("mcp-rejected", { code: "mcp-unauthorized" });
        return rejectWith(res, 401, "mcp-unauthorized", { "www-authenticate": "Bearer" });
      }
      if (req.method !== "POST") return rejectEmpty(res, 405, { allow: "POST" });
      deps.onAuthorized();
      const read = await readBody(req, deps.limits.maxBodyBytes);
      if (read.tooLarge) {
        deps.logger.error("mcp-rejected", { code: "mcp-body-too-large" });
        return rejectTooLarge(res, deps.limits.maxBodyBytes);
      }
      const body = parseJson(read.text);
      if (!withinRate(callCount(body))) {
        deps.logger.error("mcp-rejected", { code: "mcp-rate-limited" });
        return rejectWith(res, 429, "mcp-rate-limited");
      }
      await serveTools(req, res, body.ok ? body.value : read.text);
    } catch {
      deps.logger.error("mcp-request-failed", {});
      if (res.headersSent) {
        res.end();
        return;
      }
      rejectEmpty(res, 500);
    }
  };

  const httpServer = createServer((req, res) => {
    void handle(req, res);
  });
  httpServer.on("error", () => {
    if (httpServer.listening) deps.logger.error("mcp-server-error", {});
  });

  return {
    start: (port) =>
      new Promise((resolve) => {
        const onError = (): void => {
          deps.logger.error("mcp-port-in-use", { code: "mcp-port-in-use" });
          resolve({ ok: false, code: "mcp-port-in-use" });
        };
        httpServer.once("error", onError);
        httpServer.listen(port, MCP.host, () => {
          httpServer.off("error", onError);
          deps.logger.info("mcp-listening", {});
          resolve({ ok: true, value: true });
        });
      }),
    stop: () =>
      new Promise((resolve) => {
        if (!httpServer.listening) return resolve();
        httpServer.close(() => resolve());
        httpServer.closeAllConnections();
      }),
  };
};
