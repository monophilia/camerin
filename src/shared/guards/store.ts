import {
  CHAT_ROLES,
  CHAT_STATES,
  DEFAULT_SETTINGS,
  FRAMING_PREFERENCES,
  ITEM_STATUSES,
  LEGACY_STORE_KEYS,
  NEWS_SOURCES,
  NOTICE_KINDS,
  OUTBOX_STATES,
  REQUEST_KINDS,
  REQUEST_PRIORITIES,
  REQUEST_STATUSES,
  STORE_LIMITS,
  TASK_STATES,
  TTS_ENGINE_IDS,
} from "../../contract/types";
import type {
  ChatMessage,
  Json,
  NewsItem,
  OrcaChat,
  OrcaData,
  OrcaItem,
  OrcaNotice,
  OrcaQuestion,
  OrcaQuestionOption,
  OrcaTask,
  OutboxEntry,
  RequestItem,
  RequestReply,
  ScheduleItem,
  Settings,
  StoreData,
} from "../../contract/types";
import {
  type Bounds,
  isWithinBounds,
  LATITUDE_BOUNDS,
  LONGITUDE_BOUNDS,
  PORT_BOUNDS,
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

const isRequestReply = shape<RequestReply>({ at: limited("at"), text: limited("text") });

const isRequestItem = shape<RequestItem>({
  id: limited("id"),
  title: limited("title"),
  kind: oneOf(REQUEST_KINDS),
  priority: oneOf(REQUEST_PRIORITIES),
  detail: limited("detail"),
  createdAt: limited("createdAt"),
  status: oneOf(REQUEST_STATUSES),
  claimedBy: nullable(limited("claimedBy")),
  replies: listOf(isRequestReply, STORE_LIMITS.repliesPerRequest),
});

const within =
  (bounds: Bounds): Guard<number> =>
  (value): value is number =>
    isFiniteNumber(value) && isWithinBounds(value, bounds);

export const isSettings = shape<Settings>({
  voice: shape<Settings["voice"]>({
    enabled: isBoolean,
    volume: within(VOLUME_BOUNDS),
    engine: oneOf(TTS_ENGINE_IDS),
    enginePath: limited("enginePath"),
    speakerStyleId: nullable(within(STYLE_BOUNDS)),
  }),
  weather: shape<Settings["weather"]>({
    latitude: within(LATITUDE_BOUNDS),
    longitude: within(LONGITUDE_BOUNDS),
    cityLabel: limited("cityLabel"),
  }),
  news: shape<Settings["news"]>({ feedUrls: listOf(limited("feedUrls"), STORE_LIMITS.feedUrls) }),
  mcp: shape<Settings["mcp"]>({ enabled: isBoolean, port: within(PORT_BOUNDS) }),
  orca: shape<Settings["orca"]>({ appPath: limited("appPath") }),
  display: shape<Settings["display"]>({ framing: oneOf(FRAMING_PREFERENCES) }),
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
  request: shape<OutboxOf<"request">>({
    id: limited("id"),
    kind: literal("request"),
    state: oneOf(OUTBOX_STATES),
    createdAt: limited("createdAt"),
    requestId: limited("requestId"),
    chatId: nullable(limited("chatId")),
    title: limited("title"),
    requestKind: oneOf(REQUEST_KINDS),
    priority: oneOf(REQUEST_PRIORITIES),
    detail: limited("detail"),
  }),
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

const withDefaultDisplay = (settings: Json): Json =>
  isJsonObject(settings) && !Object.hasOwn(settings, "display") ? { ...settings, display: DEFAULT_SETTINGS.display } : settings;

const normalizeEntry = ([key, entry]: readonly [string, Json]): readonly [string, Json] =>
  key === "settings" ? [key, withDefaultDisplay(entry)] : [key, entry];

export const normalizeStoreJson = (value: Json): Json =>
  isJsonObject(value)
    ? Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => !legacyKeys.includes(key))
          .map(normalizeEntry),
      )
    : value;

export const isStoreData = shape<StoreData>({
  version: literal(1),
  schedule: listOf(isScheduleItem, STORE_LIMITS.schedule),
  news: listOf(isNewsItem, STORE_LIMITS.news),
  requests: listOf(isRequestItem, STORE_LIMITS.requests),
  settings: isSettings,
  orca: isOrcaData,
});
