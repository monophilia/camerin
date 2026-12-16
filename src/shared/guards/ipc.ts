import { PANEL_IDS } from "../../contract/types";
import type {
  OrcaAnswerRequest,
  OrcaSendChatRequest,
  OrcaSendTodoRequest,
  OrcaWatchChatRequest,
  PostalLookupRequest,
  RssNewsInput,
  SpeechTrigger,
  StoreMutation,
} from "../../contract/types";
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
  "todo.add": shape<MutationOf<"todo.add">>({ op: literal("todo.add"), title: limited("title"), memo: limited("memo") }),
  "todo.toggle": shape<MutationOf<"todo.toggle">>({ op: literal("todo.toggle"), id: limited("id") }),
  "todo.delete": shape<MutationOf<"todo.delete">>({ op: literal("todo.delete"), id: limited("id") }),
  "notice.read": shape<MutationOf<"notice.read">>({ op: literal("notice.read"), id: limited("id") }),
  "notice.read-all": shape<MutationOf<"notice.read-all">>({ op: literal("notice.read-all") }),
  "news.ingest-rss": shape<MutationOf<"news.ingest-rss">>({ op: literal("news.ingest-rss"), items: listOf(isRssNewsInput) }),
  "settings.update": shape<MutationOf<"settings.update">>({ op: literal("settings.update"), settings: isSettings }),
};

const TRIGGER_GUARDS: { readonly [Kind in SpeechTrigger["kind"]]: Guard<TriggerOf<Kind>> } = {
  greeting: shape<TriggerOf<"greeting">>({ kind: literal("greeting") }),
  tap: shape<TriggerOf<"tap">>({ kind: literal("tap") }),
  "panel-open": shape<TriggerOf<"panel-open">>({ kind: literal("panel-open"), panel: oneOf(PANEL_IDS) }),
  "weather-open": shape<TriggerOf<"weather-open">>({ kind: literal("weather-open") }),
  "news-reaction": shape<TriggerOf<"news-reaction">>({ kind: literal("news-reaction"), newsId: limited("newsId") }),
  notice: shape<TriggerOf<"notice">>({ kind: literal("notice"), noticeId: limited("noticeId") }),
  "question-asked": shape<TriggerOf<"question-asked">>({ kind: literal("question-asked"), questionId: limited("questionId") }),
  "chat-replied": shape<TriggerOf<"chat-replied">>({ kind: literal("chat-replied"), chatId: limited("chatId") }),
  "voice-test": shape<TriggerOf<"voice-test">>({ kind: literal("voice-test") }),
};

export const isStoreMutation = (value: unknown): value is StoreMutation => Object.values(MUTATION_GUARDS).some((guard) => guard(value));

export const isSpeechTrigger = (value: unknown): value is SpeechTrigger => Object.values(TRIGGER_GUARDS).some((guard) => guard(value));

export const isOrcaSendChatRequest = shape<OrcaSendChatRequest>({ chatId: limited("chatId"), text: limited("text") });

export const isOrcaAnswerRequest = shape<OrcaAnswerRequest>({
  questionId: limited("questionId"),
  selected: listOf(isFiniteNumber),
  freeText: nullable(limited("freeText")),
});

export const isOrcaSendTodoRequest = shape<OrcaSendTodoRequest>({ todoId: limited("todoId") });

export const isOrcaWatchChatRequest = shape<OrcaWatchChatRequest>({ chatId: nullable(limited("chatId")) });

export const isPostalLookupRequest = shape<PostalLookupRequest>({ postal: limited("postal") });
