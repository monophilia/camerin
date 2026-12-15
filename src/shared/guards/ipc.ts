import { PANEL_IDS, REQUEST_KINDS, REQUEST_PRIORITIES } from "../../contract/types";
import type { RssNewsInput, SpeechTrigger, StoreMutation } from "../../contract/types";
import { type Guard, isFiniteNumber, limited, listOf, literal, nullable, oneOf, shape } from "./primitives";
import { isSettings } from "./store";

type MutationOf<Op extends StoreMutation["op"]> = Extract<StoreMutation, { readonly op: Op }>;

type TriggerOf<Kind extends SpeechTrigger["kind"]> = Extract<SpeechTrigger, { readonly kind: Kind }>;

const isRssNewsInput = shape<RssNewsInput>({
  title: limited("title"),
  url: limited("url"),
  publishedAt: limited("publishedAt"),
  tag: limited("tag"),
});

const MUTATION_GUARDS: { readonly [Op in StoreMutation["op"]]: Guard<MutationOf<Op>> } = {
  "schedule.add": shape<MutationOf<"schedule.add">>({
    op: literal("schedule.add"),
    date: limited("date"),
    time: limited("time"),
    title: limited("title"),
    category: limited("category"),
  }),
  "schedule.toggle": shape<MutationOf<"schedule.toggle">>({ op: literal("schedule.toggle"), id: limited("id") }),
  "schedule.delete": shape<MutationOf<"schedule.delete">>({ op: literal("schedule.delete"), id: limited("id") }),
  "request.create": shape<MutationOf<"request.create">>({
    op: literal("request.create"),
    title: limited("title"),
    kind: oneOf(REQUEST_KINDS),
    priority: oneOf(REQUEST_PRIORITIES),
    detail: limited("detail"),
    chatId: nullable(limited("chatId")),
  }),
  "question.answer": shape<MutationOf<"question.answer">>({
    op: literal("question.answer"),
    questionId: limited("questionId"),
    selected: listOf(isFiniteNumber),
    freeText: nullable(limited("freeText")),
  }),
  "chat.send": shape<MutationOf<"chat.send">>({ op: literal("chat.send"), chatId: limited("chatId"), text: limited("text") }),
  "notice.read": shape<MutationOf<"notice.read">>({ op: literal("notice.read"), id: limited("id") }),
  "notice.read-all": shape<MutationOf<"notice.read-all">>({ op: literal("notice.read-all") }),
  "login.claim": shape<MutationOf<"login.claim">>({ op: literal("login.claim") }),
  "news.ingest-rss": shape<MutationOf<"news.ingest-rss">>({ op: literal("news.ingest-rss"), items: listOf(isRssNewsInput) }),
  "settings.update": shape<MutationOf<"settings.update">>({ op: literal("settings.update"), settings: isSettings }),
};

const TRIGGER_GUARDS: { readonly [Kind in SpeechTrigger["kind"]]: Guard<TriggerOf<Kind>> } = {
  greeting: shape<TriggerOf<"greeting">>({ kind: literal("greeting") }),
  tap: shape<TriggerOf<"tap">>({ kind: literal("tap") }),
  fall: shape<TriggerOf<"fall">>({ kind: literal("fall") }),
  "panel-open": shape<TriggerOf<"panel-open">>({ kind: literal("panel-open"), panel: oneOf(PANEL_IDS) }),
  "news-reaction": shape<TriggerOf<"news-reaction">>({ kind: literal("news-reaction"), newsId: limited("newsId") }),
  "request-created": shape<TriggerOf<"request-created">>({ kind: literal("request-created"), requestId: limited("requestId") }),
  "request-replied": shape<TriggerOf<"request-replied">>({ kind: literal("request-replied"), requestId: limited("requestId") }),
  "login-claimed": shape<TriggerOf<"login-claimed">>({ kind: literal("login-claimed") }),
  notice: shape<TriggerOf<"notice">>({ kind: literal("notice"), noticeId: limited("noticeId") }),
  "question-asked": shape<TriggerOf<"question-asked">>({ kind: literal("question-asked"), questionId: limited("questionId") }),
  "chat-replied": shape<TriggerOf<"chat-replied">>({ kind: literal("chat-replied"), chatId: limited("chatId") }),
};

export const isStoreMutation = (value: unknown): value is StoreMutation => Object.values(MUTATION_GUARDS).some((guard) => guard(value));

export const isSpeechTrigger = (value: unknown): value is SpeechTrigger => Object.values(TRIGGER_GUARDS).some((guard) => guard(value));
