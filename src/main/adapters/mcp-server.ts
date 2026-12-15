import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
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
  STORE_LIMITS,
  TASK_STATES,
  TTS,
} from "../../contract/types";
import type { Clock, Logger, McpFailure, McpToolFailure, McpToolInputs, McpToolName, McpToolOutputs, Result } from "../../contract/types";
import { APP_DISPLAY_NAME } from "../../shared/app-identity";
import { tokenMatches } from "./mcp-token";

type McpHttpServerDeps = {
  token(): string;
  handlers: Readonly<{ [K in McpToolName]: (input: McpToolInputs[K]) => Promise<Result<McpToolOutputs[K], McpToolFailure>> }>;
  onAuthorized(): void;
  clock: Clock;
  logger: Logger;
  limits: { maxCallsPerMinute: number; maxBodyBytes: number };
};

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
  reply_request: { requestId: field("requestId"), text: field("text"), done: z.boolean() },
};

const registerTools = (server: McpServer, run: ToolRunner): void => {
  server.registerTool("heartbeat", {}, () => run("heartbeat")({}));
  server.registerTool("get_status", {}, () => run("get_status")({}));
  server.registerTool("speak", { inputSchema: INPUT_SHAPES.speak }, run("speak"));
  server.registerTool("add_news", { inputSchema: INPUT_SHAPES.add_news }, run("add_news"));
  server.registerTool("upsert_schedule", { inputSchema: INPUT_SHAPES.upsert_schedule }, run("upsert_schedule"));
  server.registerTool("sync_items", { inputSchema: INPUT_SHAPES.sync_items }, run("sync_items"));
  server.registerTool("upsert_item", { inputSchema: INPUT_SHAPES.upsert_item }, run("upsert_item"));
  server.registerTool("close_item", { inputSchema: INPUT_SHAPES.close_item }, run("close_item"));
  server.registerTool("sync_tasks", { inputSchema: INPUT_SHAPES.sync_tasks }, run("sync_tasks"));
  server.registerTool("upsert_task", { inputSchema: INPUT_SHAPES.upsert_task }, run("upsert_task"));
  server.registerTool("notify", { inputSchema: INPUT_SHAPES.notify }, run("notify"));
  server.registerTool("ask_question", { inputSchema: INPUT_SHAPES.ask_question }, run("ask_question"));
  server.registerTool("cancel_question", { inputSchema: INPUT_SHAPES.cancel_question }, run("cancel_question"));
  server.registerTool("sync_chats", { inputSchema: INPUT_SHAPES.sync_chats }, run("sync_chats"));
  server.registerTool("post_chat_message", { inputSchema: INPUT_SHAPES.post_chat_message }, run("post_chat_message"));
  server.registerTool("pull_outbox", { inputSchema: INPUT_SHAPES.pull_outbox }, run("pull_outbox"));
  server.registerTool("ack_outbox", { inputSchema: INPUT_SHAPES.ack_outbox }, run("ack_outbox"));
  server.registerTool("reply_request", { inputSchema: INPUT_SHAPES.reply_request }, run("reply_request"));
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

const rejectTooLarge = (res: ServerResponse, maxBytes: number): void => {
  res.writeHead(413, JSON_HEADERS);
  res.end(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code: -32000, message: `Payload Too Large: Request body must not exceed ${maxBytes} bytes` },
      id: null,
    }),
  );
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

export const createMcpHttpServer = (deps: McpHttpServerDeps): McpHttpServer => {
  const recentCalls: { current: readonly number[] } = { current: [] };

  const withinRate = (calls: number): boolean => {
    const now = deps.clock.now();
    const recent = recentCalls.current.filter((at) => now - at < MINUTE_MS);
    const allowed = recent.length + calls <= deps.limits.maxCallsPerMinute;
    recentCalls.current = allowed ? [...recent, ...Array.from({ length: calls }, () => now)] : recent;
    return allowed;
  };

  const runTool: ToolRunner = (name) => async (input) => {
    deps.logger.info("mcp-tool-called", { tool: name });
    const result = await deps.handlers[name](input);
    if (result.ok) return { content: [{ type: "text", text: JSON.stringify(result.value) }] };
    deps.logger.error("mcp-tool-failed", { tool: name, code: result.code });
    return { isError: true, content: [{ type: "text", text: JSON.stringify({ code: result.code }) }] };
  };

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
