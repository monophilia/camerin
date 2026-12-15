import { ITEM_STATUSES, LIST_OVERFLOW, QUESTION_STATES, QUESTION_TRANSITIONS, STORE_LIMITS } from "../../contract/types";
import type {
  ChatMessage,
  McpToolInputs,
  NewsItem,
  OrcaChat,
  OrcaCommand,
  OrcaCommandOutput,
  OrcaItem,
  OrcaNotice,
  OrcaQuestion,
  OrcaTask,
  RequestReply,
  Result,
  ScheduleItem,
  StoreData,
  StoreFailure,
} from "../../contract/types";
import { oneOf } from "../../shared/guards/primitives";
import { isStoreData } from "../../shared/guards/store";
import { questionStateOf, stepQuestions, stepRequests } from "./lifecycle";
import { type Bound, NEWS_BOUND, SCHEDULE_BOUND, appendBounded, exceedsRejectBound, messageBound, withOrca } from "./store-lists";

type Applied = Result<{ readonly store: StoreData; readonly output: OrcaCommandOutput }, StoreFailure>;
type Input<Tool extends keyof McpToolInputs> = McpToolInputs[Tool];

const ITEM_BOUND: Bound<OrcaItem> = { limit: STORE_LIMITS.items, policy: LIST_OVERFLOW.items };
const TASK_BOUND: Bound<OrcaTask> = { limit: STORE_LIMITS.tasks, policy: LIST_OVERFLOW.tasks };
const CHAT_BOUND: Bound<OrcaChat> = { limit: STORE_LIMITS.chats, policy: LIST_OVERFLOW.chats };
const NOTICE_BOUND: Bound<OrcaNotice> = { limit: STORE_LIMITS.notices, policy: LIST_OVERFLOW.notices };
const QUESTION_BOUND: Bound<OrcaQuestion> = { limit: STORE_LIMITS.questions, policy: LIST_OVERFLOW.questions };
const REPLY_BOUND: Bound<RequestReply> = { limit: STORE_LIMITS.repliesPerRequest, policy: LIST_OVERFLOW.repliesPerRequest };

const isQuestionState = oneOf(QUESTION_STATES);

const done = (store: StoreData, output: OrcaCommandOutput): Applied => ({ ok: true, value: { store, output } });
const fail = (code: StoreFailure): Applied => ({ ok: false, code });

const upsertBounded = <T>(
  list: readonly T[],
  entry: T,
  matches: (existing: T) => boolean,
  bound: Bound<T>,
): Result<readonly T[], "store-limit-exceeded"> =>
  list.some(matches) ? { ok: true, value: list.map((existing) => (matches(existing) ? entry : existing)) } : appendBounded(list, entry, bound);

const byStatusThenNewest = (a: OrcaItem, b: OrcaItem): number =>
  ITEM_STATUSES.indexOf(a.status) - ITEM_STATUSES.indexOf(b.status) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || 0;

const sortItems = (items: readonly OrcaItem[]): readonly OrcaItem[] => items.toSorted(byStatusThenNewest);

const outOfRange = (index: number, length: number): boolean => !Number.isInteger(index) || index < 0 || index >= length;

const violatesAskRule = (input: Input<"ask_question">): boolean =>
  (input.options.length === 0 && !input.allowFreeText) ||
  (input.recommended !== null && outOfRange(input.recommended, input.options.length));

const syncItems = (store: StoreData, input: Input<"sync_items">): Applied =>
  exceedsRejectBound(input.items, ITEM_BOUND)
    ? fail("store-limit-exceeded")
    : done(withOrca(store, { items: sortItems(input.items) }), { count: input.items.length });

const upsertItem = (store: StoreData, input: Input<"upsert_item">): Applied => {
  const items = upsertBounded(store.orca.items, input.item, (entry) => entry.number === input.item.number, ITEM_BOUND);
  return items.ok ? done(withOrca(store, { items: sortItems(items.value) }), { number: input.item.number }) : items;
};

const closeItem = (store: StoreData, input: Input<"close_item">): Applied => {
  if (!store.orca.items.some((entry) => entry.number === input.number)) return fail("store-not-found");
  const questions = stepQuestions(store.orca.questions, (entry) => entry.itemNumber === input.number, "close-item");
  if (!questions.ok) return questions;
  const items = store.orca.items.map((entry) => (entry.number === input.number ? { ...entry, status: input.status } : entry));
  return done(withOrca(store, { items: sortItems(items), questions: questions.value }), { number: input.number });
};

const syncTasks = (store: StoreData, input: Input<"sync_tasks">): Applied =>
  exceedsRejectBound(input.tasks, TASK_BOUND)
    ? fail("store-limit-exceeded")
    : done(withOrca(store, { tasks: input.tasks }), { count: input.tasks.length });

const upsertTask = (store: StoreData, input: Input<"upsert_task">): Applied => {
  const tasks = upsertBounded(store.orca.tasks, input.task, (entry) => entry.id === input.task.id, TASK_BOUND);
  return tasks.ok ? done(withOrca(store, { tasks: tasks.value }), { id: input.task.id }) : tasks;
};

const notify = (store: StoreData, input: Input<"notify">, now: Date, newId: () => string): Applied => {
  const notice: OrcaNotice = {
    id: newId(),
    kind: input.kind,
    title: input.title,
    body: input.body,
    itemNumber: input.itemNumber,
    createdAt: now.toISOString(),
    read: false,
  };
  const notices = appendBounded(store.orca.notices, notice, NOTICE_BOUND);
  return notices.ok ? done(withOrca(store, { notices: notices.value }), { id: notice.id }) : notices;
};

const askQuestion = (store: StoreData, input: Input<"ask_question">, now: Date): Applied => {
  if (violatesAskRule(input)) return fail("store-invalid-input");
  const next = QUESTION_TRANSITIONS[questionStateOf(store.orca.questions.find((entry) => entry.id === input.id))].ask;
  if (!isQuestionState(next)) return fail(next);
  const asked: OrcaQuestion = {
    id: input.id,
    itemNumber: input.itemNumber,
    text: input.text,
    options: input.options,
    recommended: input.recommended,
    multi: input.multi,
    allowFreeText: input.allowFreeText,
    askedAt: now.toISOString(),
    answered: next === "answered",
  };
  const questions = upsertBounded(store.orca.questions, asked, (entry) => entry.id === input.id, QUESTION_BOUND);
  return questions.ok ? done(withOrca(store, { questions: questions.value }), { id: input.id }) : questions;
};

const cancelQuestion = (store: StoreData, input: Input<"cancel_question">): Applied => {
  const questions = stepQuestions(store.orca.questions, (entry) => entry.id === input.id, "cancel");
  return questions.ok ? done(withOrca(store, { questions: questions.value }), { id: input.id }) : questions;
};

const syncChats = (store: StoreData, input: Input<"sync_chats">): Applied => {
  if (exceedsRejectBound(input.chats, CHAT_BOUND)) return fail("store-limit-exceeded");
  if (input.chats.filter((chat) => chat.isHome).length >= 2) return fail("store-invalid-input");
  const chatIds = new Set(input.chats.map((chat) => chat.id));
  const messages = store.orca.messages.filter((message) => chatIds.has(message.chatId));
  return done(withOrca(store, { chats: input.chats, messages }), { count: input.chats.length });
};

const postChatMessage = (store: StoreData, input: Input<"post_chat_message">, now: Date, newId: () => string): Applied => {
  if (!store.orca.chats.some((chat) => chat.id === input.chatId)) return fail("store-not-found");
  const message: ChatMessage = { id: newId(), chatId: input.chatId, role: "bot", text: input.text, at: now.toISOString() };
  const messages = appendBounded(store.orca.messages, message, messageBound(input.chatId));
  return messages.ok ? done(withOrca(store, { messages: messages.value }), { id: message.id }) : messages;
};

const replyRequest = (store: StoreData, input: Input<"reply_request">, now: Date): Applied => {
  const reply: RequestReply = { at: now.toISOString(), text: input.text };
  const requests = stepRequests(store.requests, input.requestId, input.done ? "reply-done" : "reply", (request) => {
    const replies = appendBounded(request.replies, reply, REPLY_BOUND);
    return replies.ok ? { ok: true, value: { ...request, replies: replies.value } } : replies;
  });
  return requests.ok ? done({ ...store, requests: requests.value }, { requestId: input.requestId }) : requests;
};

const addNews = (store: StoreData, input: Input<"add_news">, now: Date, newId: () => string): Applied => {
  const news: NewsItem = {
    id: newId(),
    source: "injected",
    title: input.title,
    summary: input.summary,
    url: input.url,
    tag: input.tag,
    publishedAt: now.toISOString(),
    reactionText: input.reactionText,
  };
  const list = appendBounded(store.news, news, NEWS_BOUND);
  return list.ok ? done({ ...store, news: list.value }, { id: news.id }) : list;
};

const upsertSchedule = (store: StoreData, input: Input<"upsert_schedule">, newId: () => string): Applied => {
  const id = input.id ?? newId();
  const entry: ScheduleItem = { id, date: input.date, time: input.time, title: input.title, category: input.category, done: input.done };
  const schedule = upsertBounded(store.schedule, entry, (existing) => existing.id === id, SCHEDULE_BOUND);
  return schedule.ok ? done({ ...store, schedule: schedule.value }, { id }) : schedule;
};

const dispatch = (store: StoreData, command: OrcaCommand, now: Date, newId: () => string): Applied => {
  switch (command.tool) {
    case "add_news":
      return addNews(store, command.input, now, newId);
    case "upsert_schedule":
      return upsertSchedule(store, command.input, newId);
    case "sync_items":
      return syncItems(store, command.input);
    case "upsert_item":
      return upsertItem(store, command.input);
    case "close_item":
      return closeItem(store, command.input);
    case "sync_tasks":
      return syncTasks(store, command.input);
    case "upsert_task":
      return upsertTask(store, command.input);
    case "notify":
      return notify(store, command.input, now, newId);
    case "ask_question":
      return askQuestion(store, command.input, now);
    case "cancel_question":
      return cancelQuestion(store, command.input);
    case "sync_chats":
      return syncChats(store, command.input);
    case "post_chat_message":
      return postChatMessage(store, command.input, now, newId);
    case "reply_request":
      return replyRequest(store, command.input, now);
  }
};

export const applyOrcaCommand = (
  store: StoreData,
  command: OrcaCommand,
  now: Date,
  newId: () => string,
): Result<{ readonly store: StoreData; readonly output: OrcaCommandOutput }, StoreFailure> => {
  const applied = dispatch(store, command, now, newId);
  return applied.ok && !isStoreData(applied.value.store) ? fail("store-invalid-input") : applied;
};
