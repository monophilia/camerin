import { FIELD_CHAR_LIMITS, OPEN_ITEM_STATUSES, ORCA_CLI, ORCA_CLI_WORK_STATES, STORE_LIMITS, UI_MESSAGES } from "../../contract/types";
import type {
  ChatMessage,
  ItemStatus,
  OrcaChat,
  OrcaCliAgent,
  OrcaCliChat,
  OrcaCliItem,
  OrcaCliQuestion,
  OrcaCliReply,
  OrcaCliTranscript,
  OrcaCliWork,
  OrcaItem,
  OrcaMirror,
  OrcaQuestion,
  OrcaTask,
  TaskState,
} from "../../contract/types";
import { truncateTail } from "../../shared/lines";

export type MirrorInput = {
  readonly items: readonly OrcaCliItem[];
  readonly work: readonly OrcaCliWork[] | null;
  readonly chats: readonly OrcaCliChat[] | null;
  readonly agents: readonly OrcaCliAgent[];
  readonly transcripts: readonly { readonly chatId: string; readonly transcript: OrcaCliTranscript }[];
};

type FieldName = keyof typeof FIELD_CHAR_LIMITS;

type OpenItem = { readonly item: OrcaCliItem; readonly status: ItemStatus };

// ORCA_CLI_WORK_STATES[state] は constructor や toString など継承された鍵も引くため、自身の鍵だけを持つ Map で引く
const WORK_STATES: ReadonlyMap<string, TaskState> = new Map(Object.entries(ORCA_CLI_WORK_STATES));

const clip = (field: FieldName, text: string): string => truncateTail(text, FIELD_CHAR_LIMITS[field]);

const clipOrNull = (field: FieldName, text: string | null): string | null => (text === null ? null : clip(field, text));

const toIso = (ms: number): string => {
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
};

const newestFirst = <T>(list: readonly T[], timeOf: (entry: T) => number): readonly T[] => list.toSorted((a, b) => timeOf(b) - timeOf(a));

const openStatusOf = (status: string): ItemStatus | undefined => OPEN_ITEM_STATUSES.find((open) => open === status.replaceAll("_", "-"));

const openItems = (items: readonly OrcaCliItem[]): readonly OpenItem[] =>
  newestFirst(
    items.flatMap((item) => {
      const status = openStatusOf(item.status);
      return status === undefined ? [] : [{ item, status }];
    }),
    ({ item }) => item.updatedAt,
  ).slice(0, STORE_LIMITS.items);

const toItem = ({ item, status }: OpenItem): OrcaItem => ({
  number: item.number,
  title: clip("title", item.title),
  description: clip("description", item.description ?? ""),
  doneMeans: clip("doneMeans", item.doneMeans ?? ""),
  status,
  chatId: clipOrNull("chatId", item.chatId),
  updatedAt: toIso(item.updatedAt),
});

const toQuestion = (item: OrcaCliItem, question: OrcaCliQuestion, index: number, text: string, replies: readonly OrcaCliReply[]): OrcaQuestion => {
  const options = replies.slice(0, STORE_LIMITS.questionOptions).map((reply) => ({ label: clip("label", reply.label), detail: null }));
  const recommendedAt = replies.findIndex((reply) => reply.recommended);
  return {
    id: clip("id", `${ORCA_CLI.questionIdPrefix}${item.number}:${question.eventId}:${index}`),
    itemNumber: item.number,
    text: clip("text", text),
    options,
    recommended: recommendedAt >= 0 && recommendedAt < options.length ? recommendedAt : null,
    multi: false,
    allowFreeText: true,
    askedAt: toIso(item.updatedAt),
    answered: false,
  };
};

const questionsOf = (item: OrcaCliItem, question: OrcaCliQuestion): readonly OrcaQuestion[] =>
  question.decisions.length === 0
    ? [toQuestion(item, question, 0, question.gist === "" ? question.text : question.gist, [])]
    : question.decisions.map((decision, index) =>
        toQuestion(item, question, index, index === 0 && question.gist !== "" ? `${question.gist}\n\n${decision.question}` : decision.question, decision.replies),
      );

const toTask = (work: OrcaCliWork): OrcaTask => ({
  id: clip("id", work.id),
  title: clip("title", work.title),
  state: WORK_STATES.get(work.state) ?? "running",
  itemNumber: null,
  agent: clipOrNull("agent", work.agent),
  updatedAt: toIso(work.startedAt),
});

const toChat = (chat: OrcaCliChat, isHome: boolean, working: ReadonlySet<string>): OrcaChat => ({
  id: clip("id", chat.id),
  title: chat.title === null ? UI_MESSAGES.chatUntitled : clip("title", chat.title),
  state: working.has(chat.id) ? "active" : "idle",
  isHome,
  summary: clipOrNull("summary", chat.lastSaid ?? chat.lastAsked),
  lastActivityAt: toIso(chat.lastActivityAt),
});

const toChats = (chats: readonly OrcaCliChat[], agents: readonly OrcaCliAgent[]): readonly OrcaChat[] => {
  const working = new Set(agents.filter((agent) => agent.kind === "chat" && agent.state === "working").map((agent) => agent.orcaSessionId));
  const open = chats.filter((chat) => !chat.closed);
  const homeIndex = open.findIndex((chat) => chat.home);
  const home = open.filter((_, index) => index === homeIndex).map((chat) => toChat(chat, true, working));
  const rest = newestFirst(
    open.filter((_, index) => index !== homeIndex),
    (chat) => chat.lastActivityAt,
  ).map((chat) => toChat(chat, false, working));
  return [...home, ...rest].slice(0, STORE_LIMITS.chats);
};

const toTranscript = ({ chatId, transcript }: MirrorInput["transcripts"][number]): OrcaMirror["transcripts"][number] => ({
  chatId: clip("chatId", chatId),
  messages: transcript.entries.slice(-STORE_LIMITS.messagesPerChat).map(
    (entry, index): ChatMessage => ({
      id: clip("id", `${ORCA_CLI.questionIdPrefix}${chatId}:${index}`),
      chatId: clip("chatId", chatId),
      role: entry.role === "user" ? "user" : "bot",
      text: clip("text", entry.text),
      at: "",
    }),
  ),
});

export const buildMirror = ({ items, work, chats, agents, transcripts }: MirrorInput): OrcaMirror => {
  const open = openItems(items);
  return {
    items: open.map(toItem),
    questions: open.flatMap(({ item }) => (item.question === null ? [] : questionsOf(item, item.question))),
    tasks: work === null ? null : newestFirst(work, (entry) => entry.startedAt).slice(0, STORE_LIMITS.tasks).map(toTask),
    chats: chats === null ? null : toChats(chats, agents),
    transcripts: transcripts.map(toTranscript),
  };
};
