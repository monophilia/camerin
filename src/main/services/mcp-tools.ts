import { ORCA_LINK } from "../../contract/types";
import type {
  AppStatus,
  McpToolFailure,
  McpToolInputs,
  McpToolName,
  McpToolOutputs,
  NoticeKind,
  OrcaCommand,
  OrcaCommandOutput,
  Result,
  StoreFailure,
} from "../../contract/types";
import type { SpeechService } from "./speech";
import type { StoreService } from "./store-service";

type McpToolDeps = {
  readonly store: StoreService;
  readonly speech: SpeechService;
  status(): AppStatus;
  onAttention(kind: NoticeKind, title: string): void;
};

type McpToolHandlers = Readonly<{
  [K in McpToolName]: (input: McpToolInputs[K]) => Promise<Result<McpToolOutputs[K], McpToolFailure>>;
}>;

type Accepts<Out extends OrcaCommandOutput> = (output: OrcaCommandOutput) => output is Out;

const hasId = (output: OrcaCommandOutput): output is McpToolOutputs["notify"] => "id" in output;
const hasCount = (output: OrcaCommandOutput): output is McpToolOutputs["sync_items"] => "count" in output;
const hasNumber = (output: OrcaCommandOutput): output is McpToolOutputs["upsert_item"] => "number" in output;
const hasRequestId = (output: OrcaCommandOutput): output is McpToolOutputs["reply_request"] => "requestId" in output;

const MISMATCH: Result<never, StoreFailure> = { ok: false, code: "store-invalid-input" };

const mapOk = <T, U, C extends string>(result: Result<T, C>, convert: (value: T) => U): Result<U, C> =>
  result.ok ? { ok: true, value: convert(result.value) } : result;

const tap = <T, C extends string>(result: Result<T, C>, effect: (value: T) => void): Result<T, C> => {
  if (result.ok) effect(result.value);
  return result;
};

export const createMcpToolHandlers = (deps: McpToolDeps): McpToolHandlers => {
  const { store, speech } = deps;

  const apply = async <Out extends OrcaCommandOutput>(
    command: OrcaCommand,
    accepts: Accepts<Out>,
  ): Promise<Result<Out, StoreFailure>> => {
    const applied = await store.command(command);
    if (!applied.ok) return applied;
    return accepts(applied.value) ? { ok: true, value: applied.value } : MISMATCH;
  };

  return {
    heartbeat: async () => {
      const status = deps.status();
      return {
        ok: true,
        value: {
          pendingOutbox: status.pendingOutbox,
          openQuestions: status.openQuestions,
          heartbeatHintMs: ORCA_LINK.heartbeatHintMs,
        },
      };
    },
    get_status: async () => ({ ok: true, value: deps.status() }),
    speak: async (input) => mapOk(speech.inject(input.text, input.expression), (outcome) => ({ outcome })),
    add_news: (input) => apply({ tool: "add_news", input }, hasId),
    upsert_schedule: (input) => apply({ tool: "upsert_schedule", input }, hasId),
    sync_items: (input) => apply({ tool: "sync_items", input }, hasCount),
    upsert_item: (input) => apply({ tool: "upsert_item", input }, hasNumber),
    close_item: (input) => apply({ tool: "close_item", input }, hasNumber),
    sync_tasks: (input) => apply({ tool: "sync_tasks", input }, hasCount),
    upsert_task: (input) => apply({ tool: "upsert_task", input }, hasId),
    notify: async (input) =>
      tap(await apply({ tool: "notify", input }, hasId), (output) => {
        deps.onAttention(input.kind, input.title);
        if (input.speak) speech.announce({ kind: "notice", noticeId: output.id });
      }),
    ask_question: async (input) =>
      tap(await apply({ tool: "ask_question", input }, hasId), () => {
        deps.onAttention("needs-you", input.text);
        speech.announce({ kind: "question-asked", questionId: input.id });
      }),
    cancel_question: (input) => apply({ tool: "cancel_question", input }, hasId),
    sync_chats: (input) => apply({ tool: "sync_chats", input }, hasCount),
    post_chat_message: async (input) =>
      tap(await apply({ tool: "post_chat_message", input }, hasId), () => {
        speech.announce({ kind: "chat-replied", chatId: input.chatId });
      }),
    pull_outbox: async (input) => mapOk(await store.pull(input.limit), (entries) => ({ entries })),
    ack_outbox: async (input) => mapOk(await store.ack(input.ids), (acked) => ({ acked })),
    reply_request: async (input) =>
      tap(await apply({ tool: "reply_request", input }, hasRequestId), () => {
        speech.announce({ kind: "request-replied", requestId: input.requestId });
      }),
  };
};
