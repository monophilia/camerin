import { LIST_OVERFLOW, QUESTION_STATES, QUESTION_TRANSITIONS, STORE_LIMITS } from "../../contract/types";
import type {
  ChatMessage,
  NewsItem,
  OrcaData,
  OrcaQuestion,
  OutboxEntry,
  RequestItem,
  Result,
  RssNewsInput,
  ScheduleItem,
  StoreData,
  StoreFailure,
  StoreMutation,
} from "../../contract/types";
import { oneOf } from "../../shared/guards/primitives";
import { isStoreData } from "../../shared/guards/store";

type Applied = Result<StoreData, StoreFailure>;
type Mutation<Op extends StoreMutation["op"]> = Extract<StoreMutation, { readonly op: Op }>;
type Overflow = (typeof LIST_OVERFLOW)[keyof typeof LIST_OVERFLOW];
type Bound<T> = {
  readonly limit: number;
  readonly policy: Overflow;
  readonly inScope?: (entry: T) => boolean;
  readonly droppable?: (entry: T) => boolean;
};

const SCHEDULE_BOUND: Bound<ScheduleItem> = { limit: STORE_LIMITS.schedule, policy: LIST_OVERFLOW.schedule };
const NEWS_BOUND: Bound<NewsItem> = { limit: STORE_LIMITS.news, policy: LIST_OVERFLOW.news };
const REQUEST_BOUND: Bound<RequestItem> = {
  limit: STORE_LIMITS.requests,
  policy: LIST_OVERFLOW.requests,
  droppable: (request) => request.status === "done",
};
const OUTBOX_BOUND: Bound<OutboxEntry> = {
  limit: STORE_LIMITS.outbox,
  policy: LIST_OVERFLOW.outbox,
  droppable: (entry) => entry.state === "acked",
};
const messageBound = (chatId: string): Bound<ChatMessage> => ({
  limit: STORE_LIMITS.messagesPerChat,
  policy: LIST_OVERFLOW.messagesPerChat,
  inScope: (message) => message.chatId === chatId,
});

const isQuestionState = oneOf(QUESTION_STATES);

const ok = (value: StoreData): Applied => ({ ok: true, value });
const fail = (code: StoreFailure): Applied => ({ ok: false, code });

const withOrca = (store: StoreData, orca: Partial<OrcaData>): StoreData => ({ ...store, orca: { ...store.orca, ...orca } });

const appendBounded = <T>(list: readonly T[], item: T, bound: Bound<T>): Result<readonly T[], "store-limit-exceeded"> => {
  const { limit, policy, inScope = () => true, droppable = () => false } = bound;
  if (list.filter(inScope).length < limit) return { ok: true, value: [...list, item] };
  const victim =
    policy === "reject" ? -1 : list.findIndex((entry) => inScope(entry) && (policy === "drop-oldest" || droppable(entry)));
  return victim < 0
    ? { ok: false, code: "store-limit-exceeded" }
    : { ok: true, value: [...list.filter((_, index) => index !== victim), item] };
};

const enqueue = (store: StoreData, entry: OutboxEntry): Applied => {
  const outbox = appendBounded(store.orca.outbox, entry, OUTBOX_BOUND);
  return outbox.ok ? ok(withOrca(store, { outbox: outbox.value })) : outbox;
};

const pad = (value: number, width: number): string => String(value).padStart(width, "0");

const localDate = (date: Date): string => `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;

const previousDay = (date: Date): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1);

const violatesQuestionRule = (question: OrcaQuestion, selected: readonly number[], freeText: string | null): boolean =>
  (!question.multi && selected.length > 1) ||
  (selected.length === 0 && freeText === null) ||
  (!question.allowFreeText && freeText !== null);

const addSchedule = (store: StoreData, mutation: Mutation<"schedule.add">, newId: () => string): Applied => {
  const item: ScheduleItem = {
    id: newId(),
    date: mutation.date,
    time: mutation.time,
    title: mutation.title,
    category: mutation.category,
    done: false,
  };
  const schedule = appendBounded(store.schedule, item, SCHEDULE_BOUND);
  return schedule.ok ? ok({ ...store, schedule: schedule.value }) : schedule;
};

const toggleSchedule = (store: StoreData, id: string): Applied =>
  store.schedule.some((item) => item.id === id)
    ? ok({ ...store, schedule: store.schedule.map((item) => (item.id === id ? { ...item, done: !item.done } : item)) })
    : fail("store-not-found");

const deleteSchedule = (store: StoreData, id: string): Applied =>
  store.schedule.some((item) => item.id === id)
    ? ok({ ...store, schedule: store.schedule.filter((item) => item.id !== id) })
    : fail("store-not-found");

const claimLogin = (store: StoreData, now: Date): Applied => {
  const today = localDate(now);
  const { lastClaimDate, streakDays } = store.login;
  if (lastClaimDate === today) return fail("store-conflict");
  const continued = lastClaimDate === localDate(previousDay(now));
  return ok({ ...store, login: { streakDays: continued ? streakDays + 1 : 1, lastClaimDate: today } });
};

const createRequest = (store: StoreData, mutation: Mutation<"request.create">, now: Date, newId: () => string): Applied => {
  const request: RequestItem = {
    id: newId(),
    title: mutation.title,
    kind: mutation.kind,
    priority: mutation.priority,
    detail: mutation.detail,
    createdAt: now.toISOString(),
    status: "open",
    claimedBy: null,
    replies: [],
  };
  const requests = appendBounded(store.requests, request, REQUEST_BOUND);
  return requests.ok
    ? enqueue(
        { ...store, requests: requests.value },
        {
          id: newId(),
          kind: "request",
          state: "queued",
          createdAt: request.createdAt,
          requestId: request.id,
          chatId: mutation.chatId,
          title: mutation.title,
          requestKind: mutation.kind,
          priority: mutation.priority,
          detail: mutation.detail,
        },
      )
    : requests;
};

const answerQuestion = (store: StoreData, mutation: Mutation<"question.answer">, now: Date, newId: () => string): Applied => {
  const question = store.orca.questions.find((entry) => entry.id === mutation.questionId);
  if (question === undefined) return fail("store-not-found");
  const freeText = mutation.freeText === "" ? null : mutation.freeText;
  if (violatesQuestionRule(question, mutation.selected, freeText)) return fail("store-invalid-input");
  const next = QUESTION_TRANSITIONS[question.answered ? "answered" : "unanswered"].answer;
  if (!isQuestionState(next)) return fail(next);
  const questions = store.orca.questions.map((entry) =>
    entry.id === question.id ? { ...entry, answered: next === "answered" } : entry,
  );
  return enqueue(withOrca(store, { questions }), {
    id: newId(),
    kind: "answer",
    state: "queued",
    createdAt: now.toISOString(),
    questionId: question.id,
    askedAt: question.askedAt,
    itemNumber: question.itemNumber,
    selected: mutation.selected,
    freeText,
  });
};

const sendChat = (store: StoreData, mutation: Mutation<"chat.send">, now: Date, newId: () => string): Applied => {
  if (!store.orca.chats.some((chat) => chat.id === mutation.chatId)) return fail("store-not-found");
  const message: ChatMessage = {
    id: newId(),
    chatId: mutation.chatId,
    role: "user",
    text: mutation.text,
    at: now.toISOString(),
  };
  const messages = appendBounded(store.orca.messages, message, messageBound(mutation.chatId));
  return messages.ok
    ? enqueue(withOrca(store, { messages: messages.value }), {
        id: newId(),
        kind: "message",
        state: "queued",
        createdAt: message.at,
        chatId: message.chatId,
        messageId: message.id,
        text: message.text,
      })
    : messages;
};

const readNotice = (store: StoreData, id: string): Applied =>
  store.orca.notices.some((notice) => notice.id === id)
    ? ok(withOrca(store, { notices: store.orca.notices.map((notice) => (notice.id === id ? { ...notice, read: true } : notice)) }))
    : fail("store-not-found");

const readAllNotices = (store: StoreData): Applied =>
  ok(withOrca(store, { notices: store.orca.notices.map((notice) => ({ ...notice, read: true })) }));

const toNewsItem = (input: RssNewsInput, id: string): NewsItem => ({
  id,
  source: "rss",
  title: input.title,
  summary: null,
  url: input.url,
  tag: input.tag,
  publishedAt: input.publishedAt,
  reactionText: null,
});

const ingestRss = (store: StoreData, mutation: Mutation<"news.ingest-rss">, newId: () => string): Applied => {
  const oldestFirst = mutation.items.toSorted((a, b) => Date.parse(a.publishedAt) - Date.parse(b.publishedAt));
  const news = oldestFirst.reduce<Result<readonly NewsItem[], "store-limit-exceeded">>(
    (acc, input) =>
      acc.ok && !acc.value.some((item) => item.url === input.url)
        ? appendBounded(acc.value, toNewsItem(input, newId()), NEWS_BOUND)
        : acc,
    { ok: true, value: store.news },
  );
  return news.ok ? ok({ ...store, news: news.value }) : news;
};

const apply = (store: StoreData, mutation: StoreMutation, now: Date, newId: () => string): Applied => {
  switch (mutation.op) {
    case "schedule.add":
      return addSchedule(store, mutation, newId);
    case "schedule.toggle":
      return toggleSchedule(store, mutation.id);
    case "schedule.delete":
      return deleteSchedule(store, mutation.id);
    case "request.create":
      return createRequest(store, mutation, now, newId);
    case "question.answer":
      return answerQuestion(store, mutation, now, newId);
    case "chat.send":
      return sendChat(store, mutation, now, newId);
    case "notice.read":
      return readNotice(store, mutation.id);
    case "notice.read-all":
      return readAllNotices(store);
    case "login.claim":
      return claimLogin(store, now);
    case "news.ingest-rss":
      return ingestRss(store, mutation, newId);
    case "settings.update":
      return ok({ ...store, settings: mutation.settings });
  }
};

export const applyMutation = (
  store: StoreData,
  mutation: StoreMutation,
  now: Date,
  newId: () => string,
): Result<StoreData, StoreFailure> => {
  const applied = apply(store, mutation, now, newId);
  return applied.ok && !isStoreData(applied.value) ? fail("store-invalid-input") : applied;
};
