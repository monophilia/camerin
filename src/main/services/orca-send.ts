import { ORCA_ANSWER_TEXT, ORCA_CLI, TODO_SEND } from "../../contract/types";
import type {
  OrcaAnswerRequest,
  OrcaCliPort,
  OrcaQuestion,
  OrcaSendChatRequest,
  OrcaSendFailure,
  OrcaSendTodoRequest,
  Result,
  StoreData,
  StoreFailure,
  TodoItem,
} from "../../contract/types";
import { questionTransition } from "./lifecycle";
import type { OrcaCliSync } from "./orca-cli-sync";
import { outOfRange } from "./store-lists";
import type { StoreService } from "./store-service";

export type OrcaSendResult = Result<true, OrcaSendFailure | StoreFailure>;

export interface OrcaSendPorts {
  readonly cli: OrcaCliPort;
  readonly store: Pick<StoreService, "snapshot" | "internal">;
  readonly link: { cliOk(): boolean; mcpConnected(): boolean };
  readonly sync: Pick<OrcaCliSync, "notifySent">;
}

export interface OrcaSend {
  sendChat(request: OrcaSendChatRequest): Promise<OrcaSendResult>;
  sendTodo(request: OrcaSendTodoRequest): Promise<OrcaSendResult>;
  answer(request: OrcaAnswerRequest): Promise<OrcaSendResult>;
}

type Route = "cli" | "outbox";

const SENT: OrcaSendResult = { ok: true, value: true };

const failed = (code: OrcaSendFailure | StoreFailure): OrcaSendResult => ({ ok: false, code });

const settled = (applied: Result<StoreData, StoreFailure>): OrcaSendResult => (applied.ok ? SENT : applied);

const isCliQuestion = (question: OrcaQuestion): boolean => question.id.startsWith(ORCA_CLI.questionIdPrefix);

const fill = (template: string, params: Readonly<Record<string, string>>): string =>
  template.replace(/\{(\w+)\}/g, (placeholder, name: string) => params[name] ?? placeholder);

const todoText = (todo: TodoItem): string =>
  todo.memo === "" ? `${TODO_SEND.prefix}${todo.title}` : `${TODO_SEND.prefix}${todo.title}${TODO_SEND.memoSeparator}${todo.memo}`;

const lastLine = (text: string): string => text.trimEnd().split(ORCA_ANSWER_TEXT.lineSeparator).at(-1) ?? "";

const answerText = (question: OrcaQuestion, selected: readonly number[], freeText: string | null): string => {
  const header =
    question.itemNumber === null
      ? ORCA_ANSWER_TEXT.standaloneHeader
      : fill(ORCA_ANSWER_TEXT.header, { number: String(question.itemNumber) });
  const labels = selected.flatMap((index) => question.options[index]?.label ?? []);
  const choice =
    labels.length === 0
      ? []
      : [fill(ORCA_ANSWER_TEXT.choice, { question: lastLine(question.text), labels: labels.join(ORCA_ANSWER_TEXT.labelSeparator) })];
  const supplement = freeText === null ? [] : [fill(ORCA_ANSWER_TEXT.freeText, { text: freeText })];
  return [header, ...choice, ...supplement].join(ORCA_ANSWER_TEXT.lineSeparator);
};

const violatesQuestionRule = (question: OrcaQuestion, selected: readonly number[], freeText: string | null): boolean =>
  (!question.multi && selected.length > 1) ||
  (selected.length === 0 && freeText === null) ||
  selected.some((index) => outOfRange(index, question.options.length)) ||
  new Set(selected).size !== selected.length ||
  (!question.allowFreeText && freeText !== null);

const homeChatId = (store: StoreData): string | null => store.orca.chats.find((chat) => chat.isHome)?.id ?? null;

const answerDestination = (store: StoreData, question: OrcaQuestion): string | null => {
  const item = store.orca.items.find((entry) => entry.number === question.itemNumber);
  return item?.chatId ?? homeChatId(store);
};

export const createOrcaSend = (ports: OrcaSendPorts): OrcaSend => {
  const { cli, store, link, sync } = ports;

  const routeOf = (): Route | null => {
    if (link.cliOk()) return "cli";
    return link.mcpConnected() ? "outbox" : null;
  };

  const post = async (route: Route, destination: string | null, text: string): Promise<OrcaSendResult> => {
    if (destination === null || !store.snapshot().orca.chats.some((chat) => chat.id === destination)) return failed("orca-no-destination");
    if (route === "outbox") return settled(await store.internal({ op: "outbox.chat", chatId: destination, text }));
    const sent = await cli.sendChat(destination, text);
    if (!sent.ok) return failed("orca-send-failed");
    sync.notifySent(destination);
    return SENT;
  };

  const deliver = async (destination: string | null, text: string): Promise<OrcaSendResult> => {
    const route = routeOf();
    return route === null ? failed("orca-unavailable") : post(route, destination, text);
  };

  const answerCliQuestion = async (question: OrcaQuestion, request: OrcaAnswerRequest): Promise<OrcaSendResult> => {
    const stepped = questionTransition(question, "answer");
    if (!stepped.ok) return stepped;
    const freeText = request.freeText === "" ? null : request.freeText;
    if (violatesQuestionRule(question, request.selected, freeText)) return failed("store-invalid-input");
    if (!link.cliOk()) return failed("orca-unavailable");
    const posted = await post("cli", answerDestination(store.snapshot(), question), answerText(question, request.selected, freeText));
    if (!posted.ok) return posted;
    return settled(await store.internal({ op: "question.mark-answered", questionId: question.id }));
  };

  return {
    sendChat: ({ chatId, text }) => deliver(chatId, text),
    sendTodo: async ({ todoId }) => {
      const todo = store.snapshot().todos.find((entry) => entry.id === todoId);
      if (todo === undefined) return failed("store-not-found");
      const posted = await deliver(homeChatId(store.snapshot()), todoText(todo));
      if (!posted.ok) return posted;
      return settled(await store.internal({ op: "todo.mark-sent", id: todo.id }));
    },
    answer: async (request) => {
      const question = store.snapshot().orca.questions.find((entry) => entry.id === request.questionId);
      if (question === undefined || !isCliQuestion(question)) {
        return settled(await store.internal({ op: "outbox.answer", questionId: request.questionId, selected: request.selected, freeText: request.freeText }));
      }
      return answerCliQuestion(question, request);
    },
  };
};
