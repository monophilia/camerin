import {
  CHAT_ROLES,
  CHAT_STATES,
  DEFAULT_SETTINGS,
  FRAMING_PREFERENCES,
  ITEM_STATUSES,
  LEGACY_STORE_KEYS,
  MODEL_NAME,
  MODEL_SOURCES,
  NEWS_SOURCES,
  NOTICE_KINDS,
  OUTBOX_STATES,
  STORE_LIMITS,
  TASK_STATES,
  TTS_ENGINE_IDS,
} from "../../contract/types";
import type {
  ChatMessage,
  Json,
  ModelRef,
  NewsItem,
  OrcaChat,
  OrcaData,
  OrcaItem,
  OrcaNotice,
  OrcaQuestion,
  OrcaQuestionOption,
  OrcaTask,
  OutboxEntry,
  ScheduleItem,
  Settings,
  StoreData,
  TodoItem,
} from "../../contract/types";
import {
  type Bounds,
  isWithinBounds,
  LATITUDE_BOUNDS,
  LONGITUDE_BOUNDS,
  STYLE_BOUNDS,
  VOLUME_BOUNDS,
} from "../settings-bounds";
import {
  type Guard,
  isBoolean,
  isFiniteNumber,
  limited,
  listOf,
  literal,
  nullable,
  oneOf,
  shape,
} from "./primitives";

const isScheduleItem = shape<ScheduleItem>({
  id: limited("id"),
  date: limited("date"),
  time: limited("time"),
  title: limited("title"),
  category: limited("category"),
  done: isBoolean,
});

const isNewsItem = shape<NewsItem>({
  id: limited("id"),
  source: oneOf(NEWS_SOURCES),
  title: limited("title"),
  summary: nullable(limited("summary")),
  url: nullable(limited("url")),
  tag: limited("tag"),
  publishedAt: limited("publishedAt"),
  reactionText: nullable(limited("reactionText")),
});

const isTodoItem = shape<TodoItem>({
  id: limited("id"),
  title: limited("title"),
  memo: limited("memo"),
  done: isBoolean,
  createdAt: limited("createdAt"),
  sentAt: nullable(limited("sentAt")),
});

const within =
  (bounds: Bounds): Guard<number> =>
  (value): value is number =>
    isFiniteNumber(value) && isWithinBounds(value, bounds);

const MODEL_ID = new RegExp(MODEL_NAME.pattern);

const isModelId: Guard<string> = (value): value is string => typeof value === "string" && MODEL_ID.test(value);

const isModelRef = shape<ModelRef>({ source: oneOf(MODEL_SOURCES), id: isModelId });

export const isSettings = shape<Settings>({
  voice: shape<Settings["voice"]>({
    enabled: isBoolean,
    volume: within(VOLUME_BOUNDS),
    engine: oneOf(TTS_ENGINE_IDS),
    enginePath: limited("enginePath"),
    speakerStyleId: nullable(within(STYLE_BOUNDS)),
    irodori: shape<Settings["voice"]["irodori"]>({
      binaryPath: limited("binaryPath"),
      modelPath: limited("modelPath"),
      voiceFilePath: limited("voiceFilePath"),
    }),
  }),
  weather: shape<Settings["weather"]>({
    latitude: within(LATITUDE_BOUNDS),
    longitude: within(LONGITUDE_BOUNDS),
    cityLabel: limited("cityLabel"),
  }),
  news: shape<Settings["news"]>({ feedUrls: listOf(limited("feedUrls"), STORE_LIMITS.feedUrls) }),
  mcp: shape<Settings["mcp"]>({ enabled: isBoolean }),
  orca: shape<Settings["orca"]>({ appPath: limited("appPath"), botName: limited("botName") }),
  display: shape<Settings["display"]>({ framing: oneOf(FRAMING_PREFERENCES), model: isModelRef }),
});

const isOrcaItem = shape<OrcaItem>({
  number: isFiniteNumber,
  title: limited("title"),
  description: limited("description"),
  doneMeans: limited("doneMeans"),
  status: oneOf(ITEM_STATUSES),
  chatId: nullable(limited("chatId")),
  updatedAt: limited("updatedAt"),
});

const isOrcaTask = shape<OrcaTask>({
  id: limited("id"),
  title: limited("title"),
  state: oneOf(TASK_STATES),
  itemNumber: nullable(isFiniteNumber),
  agent: nullable(limited("agent")),
  updatedAt: limited("updatedAt"),
});

const isOrcaNotice = shape<OrcaNotice>({
  id: limited("id"),
  kind: oneOf(NOTICE_KINDS),
  title: limited("title"),
  body: nullable(limited("body")),
  itemNumber: nullable(isFiniteNumber),
  createdAt: limited("createdAt"),
  read: isBoolean,
});

const isOrcaQuestionOption = shape<OrcaQuestionOption>({
  label: limited("label"),
  detail: nullable(limited("detail")),
});

const isOrcaQuestion = shape<OrcaQuestion>({
  id: limited("id"),
  itemNumber: nullable(isFiniteNumber),
  text: limited("text"),
  options: listOf(isOrcaQuestionOption, STORE_LIMITS.questionOptions),
  recommended: nullable(isFiniteNumber),
  multi: isBoolean,
  allowFreeText: isBoolean,
  askedAt: limited("askedAt"),
  answered: isBoolean,
});

const isOrcaChat = shape<OrcaChat>({
  id: limited("id"),
  title: limited("title"),
  state: oneOf(CHAT_STATES),
  isHome: isBoolean,
  summary: nullable(limited("summary")),
  lastActivityAt: limited("lastActivityAt"),
});

const isChatMessage = shape<ChatMessage>({
  id: limited("id"),
  chatId: limited("chatId"),
  role: oneOf(CHAT_ROLES),
  text: limited("text"),
  at: limited("at"),
});

type OutboxOf<K extends OutboxEntry["kind"]> = Extract<OutboxEntry, { readonly kind: K }>;

const OUTBOX_GUARDS: { readonly [K in OutboxEntry["kind"]]: Guard<OutboxOf<K>> } = {
  answer: shape<OutboxOf<"answer">>({
    id: limited("id"),
    kind: literal("answer"),
    state: oneOf(OUTBOX_STATES),
    createdAt: limited("createdAt"),
    questionId: limited("questionId"),
    askedAt: limited("askedAt"),
    itemNumber: nullable(isFiniteNumber),
    selected: listOf(isFiniteNumber),
    freeText: nullable(limited("freeText")),
  }),
  message: shape<OutboxOf<"message">>({
    id: limited("id"),
    kind: literal("message"),
    state: oneOf(OUTBOX_STATES),
    createdAt: limited("createdAt"),
    chatId: limited("chatId"),
    messageId: limited("messageId"),
    text: limited("text"),
  }),
};

const isOutboxEntry: Guard<OutboxEntry> = (value): value is OutboxEntry =>
  Object.values(OUTBOX_GUARDS).some((guard) => guard(value));

const isOrcaShape = shape<OrcaData>({
  items: listOf(isOrcaItem, STORE_LIMITS.items),
  tasks: listOf(isOrcaTask, STORE_LIMITS.tasks),
  notices: listOf(isOrcaNotice, STORE_LIMITS.notices),
  questions: listOf(isOrcaQuestion, STORE_LIMITS.questions),
  chats: listOf(isOrcaChat, STORE_LIMITS.chats),
  messages: listOf(isChatMessage),
  outbox: listOf(isOutboxEntry, STORE_LIMITS.outbox),
});

const messagesBelongToChats = (orca: OrcaData): boolean => {
  const chatIds = new Set(orca.chats.map((chat) => chat.id));
  return (
    orca.messages.every((message) => chatIds.has(message.chatId)) &&
    orca.chats.every((chat) => orca.messages.filter((message) => message.chatId === chat.id).length <= STORE_LIMITS.messagesPerChat)
  );
};

const isOrcaData: Guard<OrcaData> = (value): value is OrcaData => isOrcaShape(value) && messagesBelongToChats(value);

type JsonObject = { readonly [key: string]: Json };

const isJsonObject = (value: Json): value is JsonObject => typeof value === "object" && value !== null && !Array.isArray(value);

const legacyKeys: readonly string[] = LEGACY_STORE_KEYS;

type CompatStep = (root: JsonObject) => JsonObject;

const withoutLegacyKeys: CompatStep = (root) => Object.fromEntries(Object.entries(root).filter(([key]) => !legacyKeys.includes(key)));

const withoutKey =
  (key: string): CompatStep =>
  (target) =>
    Object.fromEntries(Object.entries(target).filter(([name]) => name !== key));

const withMissingKey = (target: JsonObject, key: string, fallback: Json): JsonObject =>
  Object.hasOwn(target, key) ? target : { ...target, [key]: fallback };

const withChild = (target: JsonObject, key: string, change: (child: Json) => Json): JsonObject => {
  const child = Object.hasOwn(target, key) ? target[key] : undefined;
  return child === undefined ? target : { ...target, [key]: change(child) };
};

const whenObject =
  (change: (child: JsonObject) => Json) =>
  (child: Json): Json =>
    isJsonObject(child) ? change(child) : child;

const isRequestEntry = (entry: Json): boolean => isJsonObject(entry) && entry["kind"] === "request";

const withoutRequestEntries = (outbox: Json): Json => (Array.isArray(outbox) ? outbox.filter((entry) => !isRequestEntry(entry)) : outbox);

const COMPAT_STEPS: readonly CompatStep[] = [
  withoutLegacyKeys,
  (root) => withChild(root, "settings", whenObject((settings) => withMissingKey(settings, "display", DEFAULT_SETTINGS.display))),
  (root) =>
    withChild(
      root,
      "settings",
      whenObject((settings) =>
        withChild(settings, "display", whenObject((display) => withMissingKey(display, "model", DEFAULT_SETTINGS.display.model))),
      ),
    ),
  (root) => withMissingKey(root, "todos", []),
  (root) =>
    withChild(
      root,
      "settings",
      whenObject((settings) =>
        withChild(settings, "orca", whenObject((orca) => withMissingKey(orca, "botName", DEFAULT_SETTINGS.orca.botName))),
      ),
    ),
  (root) => withChild(root, "orca", whenObject((orca) => withChild(orca, "outbox", withoutRequestEntries))),
  (root) =>
    withChild(
      root,
      "settings",
      whenObject((settings) =>
        withChild(settings, "voice", whenObject((voice) => withMissingKey(voice, "irodori", DEFAULT_SETTINGS.voice.irodori))),
      ),
    ),
  (root) => withChild(root, "settings", whenObject((settings) => withChild(settings, "mcp", whenObject(withoutKey("port"))))),
];

export const normalizeStoreJson = (value: Json): Json =>
  isJsonObject(value) ? COMPAT_STEPS.reduce((root, step) => step(root), value) : value;

export const isStoreData = shape<StoreData>({
  version: literal(1),
  schedule: listOf(isScheduleItem, STORE_LIMITS.schedule),
  news: listOf(isNewsItem, STORE_LIMITS.news),
  todos: listOf(isTodoItem, STORE_LIMITS.todos),
  settings: isSettings,
  orca: isOrcaData,
});
