import { FIELD_CHAR_LIMITS, LIST_OVERFLOW, ORCA_CLI, STORE_LIMITS } from "../../contract/types";
import type {
  ChatMessage,
  NewsItem,
  OrcaChat,
  OrcaData,
  OrcaMirror,
  OrcaQuestion,
  OutboxEntry,
  Result,
  RssNewsInput,
  ScheduleItem,
  Settings,
  StoreData,
  StoreFailure,
  StoreInternalOp,
  StoreMutation,
  TodoItem,
} from "../../contract/types";
import { isStoreData } from "../../shared/guards/store";
import { truncateTail } from "../../shared/lines";
import { stepQuestions } from "./lifecycle";
import {
  type Bound,
  NEWS_BOUND,
  SCHEDULE_BOUND,
  TODO_BOUND,
  appendBounded,
  exceedsRejectBound,
  messageBound,
  outOfRange,
  withOrca,
} from "./store-lists";

type Applied = Result<StoreData, StoreFailure>;
type Mutation<Op extends StoreMutation["op"]> = Extract<StoreMutation, { readonly op: Op }>;
type InternalOp<Op extends StoreInternalOp["op"]> = Extract<StoreInternalOp, { readonly op: Op }>;

const FEED_URL_BOUND: Bound<string> = { limit: STORE_LIMITS.feedUrls, policy: LIST_OVERFLOW.feedUrls };
const OUTBOX_BOUND: Bound<OutboxEntry> = {
  limit: STORE_LIMITS.outbox,
  policy: LIST_OVERFLOW.outbox,
  droppable: (entry) => entry.state === "acked",
};

const ok = (value: StoreData): Applied => ({ ok: true, value });
const fail = (code: StoreFailure): Applied => ({ ok: false, code });

const enqueue = (store: StoreData, entry: OutboxEntry): Applied => {
  const outbox = appendBounded(store.orca.outbox, entry, OUTBOX_BOUND);
  return outbox.ok ? ok(withOrca(store, { outbox: outbox.value })) : outbox;
};

export const violatesQuestionRule = (question: OrcaQuestion, selected: readonly number[], freeText: string | null): boolean =>
  (!question.multi && selected.length > 1) ||
  (selected.length === 0 && freeText === null) ||
  selected.some((index) => outOfRange(index, question.options.length)) ||
  new Set(selected).size !== selected.length ||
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

const addTodo = (store: StoreData, mutation: Mutation<"todo.add">, now: Date, newId: () => string): Applied => {
  const title = truncateTail(mutation.title.trim(), FIELD_CHAR_LIMITS.title);
  if (title === "") return fail("store-invalid-input");
  const todo: TodoItem = {
    id: newId(),
    title,
    memo: truncateTail(mutation.memo.trim(), FIELD_CHAR_LIMITS.memo),
    done: false,
    createdAt: now.toISOString(),
    sentAt: null,
  };
  const todos = appendBounded(store.todos, todo, TODO_BOUND);
  return todos.ok ? ok({ ...store, todos: todos.value }) : todos;
};

const toggleTodo = (store: StoreData, id: string): Applied =>
  store.todos.some((todo) => todo.id === id)
    ? ok({ ...store, todos: store.todos.map((todo) => (todo.id === id ? { ...todo, done: !todo.done } : todo)) })
    : fail("store-not-found");

const deleteTodo = (store: StoreData, id: string): Applied =>
  store.todos.some((todo) => todo.id === id)
    ? ok({ ...store, todos: store.todos.filter((todo) => todo.id !== id) })
    : fail("store-not-found");

const markTodoSent = (store: StoreData, id: string, now: Date): Applied =>
  store.todos.some((todo) => todo.id === id)
    ? ok({ ...store, todos: store.todos.map((todo) => (todo.id === id ? { ...todo, sentAt: now.toISOString() } : todo)) })
    : fail("store-not-found");

const markAnswered = (store: StoreData, questionId: string): Applied => {
  const questions = stepQuestions(store.orca.questions, (entry) => entry.id === questionId, "answer");
  return questions.ok ? ok(withOrca(store, { questions: questions.value })) : questions;
};

const answerQuestion = (store: StoreData, op: InternalOp<"outbox.answer">, now: Date, newId: () => string): Applied => {
  const question = store.orca.questions.find((entry) => entry.id === op.questionId);
  if (question === undefined) return fail("store-not-found");
  const freeText = op.freeText === "" ? null : op.freeText;
  if (violatesQuestionRule(question, op.selected, freeText)) return fail("store-invalid-input");
  const answered = markAnswered(store, question.id);
  return answered.ok
    ? enqueue(answered.value, {
        id: newId(),
        kind: "answer",
        state: "queued",
        createdAt: now.toISOString(),
        questionId: question.id,
        askedAt: question.askedAt,
        itemNumber: question.itemNumber,
        selected: op.selected,
        freeText,
      })
    : answered;
};

const sendChat = (store: StoreData, op: InternalOp<"outbox.chat">, now: Date, newId: () => string): Applied => {
  if (!store.orca.chats.some((chat) => chat.id === op.chatId)) return fail("store-not-found");
  const message: ChatMessage = {
    id: newId(),
    chatId: op.chatId,
    role: "user",
    text: op.text,
    at: now.toISOString(),
  };
  const messages = appendBounded(store.orca.messages, message, messageBound(op.chatId));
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

const updateSettings = (store: StoreData, settings: Settings): Applied =>
  exceedsRejectBound(settings.news.feedUrls, FEED_URL_BOUND) ? fail("store-limit-exceeded") : ok({ ...store, settings });

const apply = (store: StoreData, mutation: StoreMutation, now: Date, newId: () => string): Applied => {
  switch (mutation.op) {
    case "schedule.add":
      return addSchedule(store, mutation, newId);
    case "schedule.toggle":
      return toggleSchedule(store, mutation.id);
    case "schedule.delete":
      return deleteSchedule(store, mutation.id);
    case "todo.add":
      return addTodo(store, mutation, now, newId);
    case "todo.toggle":
      return toggleTodo(store, mutation.id);
    case "todo.delete":
      return deleteTodo(store, mutation.id);
    case "notice.read":
      return readNotice(store, mutation.id);
    case "notice.read-all":
      return readAllNotices(store);
    case "news.ingest-rss":
      return ingestRss(store, mutation, newId);
    case "settings.update":
      return updateSettings(store, mutation.settings);
  }
};

const mirrorQuestions = (
  previous: readonly OrcaQuestion[],
  mirrored: readonly OrcaQuestion[],
  limit: number,
): readonly OrcaQuestion[] => {
  const kept = previous.filter((entry) => !entry.id.startsWith(ORCA_CLI.questionIdPrefix));
  const answeredIds = new Set(previous.filter((entry) => entry.answered).map((entry) => entry.id));
  const added = mirrored
    .slice(0, Math.max(0, limit - kept.length))
    .map((entry) => (answeredIds.has(entry.id) ? { ...entry, answered: true } : entry));
  return [...kept, ...added];
};

const mirrorMessages = (
  previous: readonly ChatMessage[],
  chats: readonly OrcaChat[],
  transcripts: OrcaMirror["transcripts"],
): readonly ChatMessage[] =>
  chats.flatMap((entry) => {
    const transcript = transcripts.find((candidate) => candidate.chatId === entry.id);
    return transcript === undefined ? previous.filter((message) => message.chatId === entry.id) : transcript.messages;
  });

export const applyMirror = (store: StoreData, mirror: OrcaMirror, questionLimit: number): StoreData => {
  const chats = mirror.chats ?? store.orca.chats;
  const orca: OrcaData = {
    ...store.orca,
    items: mirror.items,
    tasks: mirror.tasks ?? store.orca.tasks,
    chats,
    questions: mirrorQuestions(store.orca.questions, mirror.questions, questionLimit),
    messages: mirrorMessages(store.orca.messages, chats, mirror.transcripts),
  };
  return JSON.stringify(orca) === JSON.stringify(store.orca) ? store : { ...store, orca };
};

const applyInternal = (store: StoreData, op: StoreInternalOp, now: Date, newId: () => string): Applied => {
  switch (op.op) {
    case "outbox.chat":
      return sendChat(store, op, now, newId);
    case "outbox.answer":
      return answerQuestion(store, op, now, newId);
    case "question.mark-answered":
      return markAnswered(store, op.questionId);
    case "todo.mark-sent":
      return markTodoSent(store, op.id, now);
    case "orca.mirror":
      return ok(applyMirror(store, op.mirror, STORE_LIMITS.questions));
  }
};

const validated = (applied: Applied): Applied => (applied.ok && !isStoreData(applied.value) ? fail("store-invalid-input") : applied);

export const applyMutation = (
  store: StoreData,
  mutation: StoreMutation,
  now: Date,
  newId: () => string,
): Result<StoreData, StoreFailure> => validated(apply(store, mutation, now, newId));

export const applyInternalOp = (
  store: StoreData,
  op: StoreInternalOp,
  now: Date,
  newId: () => string,
): Result<StoreData, StoreFailure> => validated(applyInternal(store, op, now, newId));
