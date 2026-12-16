import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL,
  DEFAULT_SETTINGS,
  EMPTY_STORE,
  FIELD_CHAR_LIMITS,
  MODEL_CATALOG,
  MODEL_FILES,
  STORE_LIMITS,
} from "../../../src/contract/types";
import type {
  ChatMessage,
  FrontPartJson,
  FrontRigJson,
  Json,
  ModelMetaJson,
  OrcaChat,
  OrcaItem,
  ScheduleItem,
  SidePartJson,
  SideRigJson,
  SpeechTrigger,
  StoreData,
  StoreMutation,
  VoiceManifest,
} from "../../../src/contract/types";
import {
  isOrcaAnswerRequest,
  isOrcaSendChatRequest,
  isOrcaSendTodoRequest,
  isOrcaWatchChatRequest,
  isPostalLookupRequest,
  isSpeechTrigger,
  isStoreMutation,
} from "../../../src/shared/guards/ipc";
import { isFrontRigJson, isModelMetaJson, isSideRigJson } from "../../../src/shared/guards/rig";
import { isSettings, isStoreData, normalizeStoreJson } from "../../../src/shared/guards/store";
import { parseVoiceManifest } from "../../../src/shared/guards/voice";

const AT = "2026-12-15T09:00:00+09:00";

const bundledAssetRoot = fileURLToPath(new URL("../../../assets", import.meta.url));

const scheduleItem = (n: number): ScheduleItem => ({
  id: `s${n}`,
  date: "2026-12-15",
  time: "09:00",
  title: "歯医者",
  category: "私用",
  done: false,
});

const orcaItem: OrcaItem = {
  number: 1,
  title: "実装",
  description: "説明",
  doneMeans: "テストが通る",
  status: "in-progress",
  chatId: null,
  updatedAt: AT,
};

const chat = (id: string): OrcaChat => ({ id, title: "相談", state: "active", isHome: false, summary: null, lastActivityAt: AT });

const message = (n: number, chatId: string): ChatMessage => ({ id: `m${n}`, chatId, role: "user", text: "こんにちは", at: AT });

const withOrca = (orca: Partial<StoreData["orca"]>): StoreData => ({ ...EMPTY_STORE, orca: { ...EMPTY_STORE.orca, ...orca } });

const withMessages = (chats: readonly OrcaChat[], messages: readonly ChatMessage[]): StoreData => withOrca({ chats, messages });

const fullStore: StoreData = {
  version: 1,
  schedule: [scheduleItem(1), { ...scheduleItem(2), done: true }],
  news: [
    { id: "n1", source: "rss", title: "見出し", summary: null, url: null, tag: "tech", publishedAt: AT, reactionText: null },
    { id: "n2", source: "injected", title: "見出し", summary: "要約", url: "https://example.com/a", tag: "tech", publishedAt: AT, reactionText: "へえ" },
  ],
  todos: [
    { id: "td1", title: "牛乳を買う", memo: "", done: false, createdAt: AT, sentAt: null },
    { id: "td2", title: "資料を送る", memo: "宛先は後で確認", done: true, createdAt: AT, sentAt: AT },
  ],
  settings: {
    voice: {
      enabled: false,
      volume: 0.5,
      engine: "irodori",
      enginePath: "/path/to/run",
      speakerStyleId: 3,
      irodori: { binaryPath: "/path/to/speech", modelPath: "/path/to/model.gguf", voiceFilePath: "/path/to/room.voice.gguf" },
    },
    weather: { latitude: 35.68, longitude: 139.76, cityLabel: "東京" },
    news: { feedUrls: ["https://example.com/feed.xml"] },
    mcp: { enabled: true },
    orca: { appPath: "/Applications/Orca.app", botName: "room-bot" },
    display: { framing: "waist", model: DEFAULT_MODEL },
  },
  orca: {
    items: [orcaItem, { ...orcaItem, number: 2, chatId: "c1" }],
    tasks: [
      { id: "t1", title: "ビルド", state: "running", itemNumber: null, agent: null, updatedAt: AT },
      { id: "t2", title: "ビルド", state: "failed", itemNumber: 1, agent: "bot", updatedAt: AT },
    ],
    notices: [
      { id: "no1", kind: "info", title: "通知", body: null, itemNumber: null, createdAt: AT, read: false },
      { id: "no2", kind: "needs-you", title: "通知", body: "本文", itemNumber: 1, createdAt: AT, read: true },
    ],
    questions: [
      {
        id: "q1",
        itemNumber: 1,
        text: "どちらにしますか",
        options: [
          { label: "A", detail: null },
          { label: "B", detail: "詳細" },
        ],
        recommended: 0,
        multi: false,
        allowFreeText: true,
        askedAt: AT,
        answered: false,
      },
      { id: "q2", itemNumber: null, text: "自由記述", options: [], recommended: null, multi: true, allowFreeText: true, askedAt: AT, answered: true },
    ],
    chats: [chat("c1"), { ...chat("c2"), summary: "要約", state: "closed", isHome: true }],
    messages: [message(1, "c1"), { ...message(2, "c2"), role: "bot" }],
    outbox: [
      { id: "o3", kind: "answer", state: "acked", createdAt: AT, questionId: "q1", askedAt: AT, itemNumber: null, selected: [0, 1], freeText: "補足" },
      { id: "o4", kind: "answer", state: "queued", createdAt: AT, questionId: "q2", askedAt: AT, itemNumber: 1, selected: [], freeText: null },
      { id: "o5", kind: "message", state: "queued", createdAt: AT, chatId: "c1", messageId: "m1", text: "こんにちは" },
    ],
  },
};

const validMutations: readonly StoreMutation[] = [
  { op: "schedule.add", date: "2026-12-15", time: "09:00", title: "歯医者", category: "私用" },
  { op: "schedule.toggle", id: "s1" },
  { op: "schedule.delete", id: "s1" },
  { op: "todo.add", title: "牛乳を買う", memo: "" },
  { op: "todo.add", title: "資料を送る", memo: "宛先は後で確認" },
  { op: "todo.toggle", id: "td1" },
  { op: "todo.delete", id: "td1" },
  { op: "notice.read", id: "no1" },
  { op: "notice.read-all" },
  { op: "news.ingest-rss", items: [{ title: "見出し", url: "https://example.com/a", publishedAt: AT, tag: "tech" }] },
  { op: "settings.update", settings: DEFAULT_SETTINGS },
];

const validTriggers: readonly SpeechTrigger[] = [
  { kind: "greeting" },
  { kind: "tap" },
  { kind: "panel-open", panel: "schedule" },
  { kind: "weather-open" },
  { kind: "news-reaction", newsId: "n1" },
  { kind: "notice", noticeId: "no1" },
  { kind: "question-asked", questionId: "q1" },
  { kind: "chat-replied", chatId: "c1" },
  { kind: "voice-test" },
];

const legacyLogin = { streakDays: 3, lastClaimDate: "2026-12-14" };

const legacyRequests = [
  { id: "r1", title: "依頼", kind: "実装", priority: "高", detail: "詳細", createdAt: AT, status: "open", claimedBy: null, replies: [] },
];

const legacyRequestEntry = {
  id: "o1",
  kind: "request",
  state: "queued",
  createdAt: AT,
  requestId: "r1",
  chatId: null,
  title: "依頼",
  requestKind: "デザイン",
  priority: "中",
  detail: "詳細",
};

const omitKey = (record: object, key: string) => Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));

const settingsWithoutDisplay = {
  voice: fullStore.settings.voice,
  weather: fullStore.settings.weather,
  news: fullStore.settings.news,
  mcp: fullStore.settings.mcp,
  orca: fullStore.settings.orca,
};

const settingsWithoutOrcaAdditions = {
  ...fullStore.settings,
  voice: omitKey(fullStore.settings.voice, "irodori"),
  orca: omitKey(fullStore.settings.orca, "botName"),
};

const legacyStore = {
  ...omitKey(fullStore, "todos"),
  login: legacyLogin,
  requests: legacyRequests,
  settings: omitKey(settingsWithoutOrcaAdditions, "display"),
  orca: { ...fullStore.orca, outbox: [legacyRequestEntry, ...fullStore.orca.outbox] },
};

const hasKey = (value: Json, key: string): boolean => typeof value === "object" && value !== null && Object.hasOwn(value, key);

const storeOrNull = (value: Json): StoreData | null => (isStoreData(value) ? value : null);

describe("保存データの型ガード", () => {
  it("ts-guard-store-limit: 予定が上限ちょうどは通り、上限より 1 件多いと通らない", () => {
    const withSchedule = (count: number): StoreData => ({
      ...EMPTY_STORE,
      schedule: Array.from({ length: count }, (_, n) => scheduleItem(n)),
    });
    const atLimit = withSchedule(STORE_LIMITS.schedule);
    const overLimit = withSchedule(STORE_LIMITS.schedule + 1);
    expect([isStoreData(atLimit), isStoreData(overLimit)]).toEqual([true, false]);
  });

  it("ts-guard-store-enum: item の状態が列挙に無い保存データは通らない", () => {
    const withKnownStatus = withOrca({ items: [orcaItem] });
    const withUnknownStatus = { ...EMPTY_STORE, orca: { ...EMPTY_STORE.orca, items: [{ ...orcaItem, status: "paused" }] } };
    expect([isStoreData(withKnownStatus), isStoreData(withUnknownStatus)]).toEqual([true, false]);
  });

  it("ts-guard-store-orphan-message: チャットの一覧に無い chatId のメッセージを持つ保存データは、型ガードを通らない", () => {
    const withChatMessage = withMessages([chat("c1")], [message(1, "c1")]);
    const withOrphanMessage = withMessages([chat("c1")], [message(1, "c2")]);
    expect([isStoreData(withChatMessage), isStoreData(withOrphanMessage)]).toEqual([true, false]);
  });

  it("チャットごとのメッセージは上限ちょうどまで通り、1 件多いと通らない", () => {
    const messagesOf = (count: number): readonly ChatMessage[] => Array.from({ length: count }, (_, n) => message(n, "c1"));
    const atLimit = withMessages([chat("c1")], messagesOf(STORE_LIMITS.messagesPerChat));
    const overLimit = withMessages([chat("c1")], messagesOf(STORE_LIMITS.messagesPerChat + 1));
    expect([isStoreData(atLimit), isStoreData(overLimit)]).toEqual([true, false]);
  });

  it("文字列の欄は FIELD_CHAR_LIMITS の文字数ちょうどまで通り、1 文字多いと通らない", () => {
    const withTitle = (length: number): StoreData => ({
      ...EMPTY_STORE,
      schedule: [{ ...scheduleItem(1), title: "あ".repeat(length) }],
    });
    const atLimit = withTitle(FIELD_CHAR_LIMITS.title);
    const overLimit = withTitle(FIELD_CHAR_LIMITS.title + 1);
    expect([isStoreData(atLimit), isStoreData(overLimit)]).toEqual([true, false]);
  });

  it("どの種類の記録も、契約の型どおりなら通る", () => {
    expect(isStoreData(fullStore)).toBe(true);
  });

  it("設定は契約の型どおりなら通り、欄の型が違えば通らない", () => {
    const wrongType = { ...DEFAULT_SETTINGS, mcp: { enabled: "yes" } };
    expect([isSettings(DEFAULT_SETTINGS), isSettings(wrongType)]).toEqual([true, false]);
  });

  it("todos は上限ちょうどまで通り、1 件多いと通らない", () => {
    const withTodos = (count: number): StoreData => ({
      ...EMPTY_STORE,
      todos: Array.from({ length: count }, (_, n) => ({ id: `td${n}`, title: "牛乳を買う", memo: "", done: false, createdAt: AT, sentAt: null })),
    });
    expect([isStoreData(withTodos(STORE_LIMITS.todos)), isStoreData(withTodos(STORE_LIMITS.todos + 1))]).toEqual([true, false]);
  });

  const settingsWith = (section: "voice" | "weather" | "mcp" | "orca", patch: object): unknown => ({
    ...DEFAULT_SETTINGS,
    [section]: { ...DEFAULT_SETTINGS[section], ...patch },
  });

  it("orca.botName と voice.irodori の 3 つのパスは、無いか文字列でない設定を通さない", () => {
    const withIrodori = (irodori: unknown): unknown => settingsWith("voice", { irodori });
    const rejected = [
      { ...DEFAULT_SETTINGS, orca: omitKey(DEFAULT_SETTINGS.orca, "botName") },
      settingsWith("orca", { botName: 1 }),
      { ...DEFAULT_SETTINGS, voice: omitKey(DEFAULT_SETTINGS.voice, "irodori") },
      withIrodori({ ...DEFAULT_SETTINGS.voice.irodori, binaryPath: 1 }),
      withIrodori({ ...DEFAULT_SETTINGS.voice.irodori, modelPath: null }),
      withIrodori(omitKey(DEFAULT_SETTINGS.voice.irodori, "voiceFilePath")),
    ];
    expect([isSettings(DEFAULT_SETTINGS), ...rejected.map(isSettings)]).toEqual([true, ...rejected.map(() => false)]);
  });

  it("設定の orca.botName は FIELD_CHAR_LIMITS.botName の文字数ちょうどまで通り、1 文字多いと通らない", () => {
    const withBotName = (length: number): unknown => settingsWith("orca", { botName: "a".repeat(length) });
    expect([isSettings(withBotName(FIELD_CHAR_LIMITS.botName)), isSettings(withBotName(FIELD_CHAR_LIMITS.botName + 1))]).toEqual([true, false]);
  });

  it.each(["binaryPath", "modelPath", "voiceFilePath"] as const)(
    "設定の voice.irodori.%s は enginePath と同じ上限で、ちょうどまで通り、1 文字多いと通らない",
    (key) => {
      const withPath = (length: number): unknown =>
        settingsWith("voice", { irodori: { ...DEFAULT_SETTINGS.voice.irodori, [key]: "a".repeat(length) } });
      expect(FIELD_CHAR_LIMITS[key]).toBe(FIELD_CHAR_LIMITS.enginePath);
      expect([isSettings(withPath(FIELD_CHAR_LIMITS[key])), isSettings(withPath(FIELD_CHAR_LIMITS[key] + 1))]).toEqual([true, false]);
    },
  );

  it.each([
    { field: "voice.volume", section: "voice", key: "volume", accepted: [0, 1], rejected: [-0.01, 1.01] },
    { field: "voice.speakerStyleId", section: "voice", key: "speakerStyleId", accepted: [0, 3, null], rejected: [-1, 1.5] },
    { field: "weather.latitude", section: "weather", key: "latitude", accepted: [-90, 90], rejected: [-90.01, 90.01] },
    { field: "weather.longitude", section: "weather", key: "longitude", accepted: [-180, 180], rejected: [-180.01, 180.01] },
  ] as const)("設定の $field は、範囲の端ちょうどは通り、範囲を超えると通らない", ({ section, key, accepted, rejected }) => {
    const verdicts = (values: readonly (number | null)[]): readonly boolean[] =>
      values.map((value) => isSettings(settingsWith(section, { [key]: value })));
    expect([verdicts(accepted), verdicts(rejected)]).toEqual([accepted.map(() => true), rejected.map(() => false)]);
  });

  it("範囲外の設定は、設定の更新の変更としても通らない", () => {
    const outOfRange = settingsWith("voice", { volume: 1.01 });
    expect([isStoreMutation({ op: "settings.update", settings: DEFAULT_SETTINGS }), isStoreMutation({ op: "settings.update", settings: outOfRange })]).toEqual([
      true,
      false,
    ]);
  });

  it("ts-settings-framing: display.framing が 3 つの値のどれでもない設定は型ガードを通らない", () => {
    expect(isSettings({ ...DEFAULT_SETTINGS, display: { framing: "full" } })).toBe(false);
  });

  it("tsh-store-model-guard: display.model は、id が MODEL_NAME.pattern に合い source が builtin か user の時だけ型ガードを通る", () => {
    const withModel = (model: object): unknown => ({ ...DEFAULT_SETTINGS, display: { framing: "auto", model } });
    const valid = (id: string, source = "builtin"): boolean => isSettings(withModel({ source, id }));
    const id64 = "a".repeat(64);
    const id65 = "a".repeat(65);
    expect([valid(id64), valid(id65), valid("../x")]).toEqual([true, false, false]);
    expect([valid(id64, "user"), valid(""), valid("violet-gothic", "remote")]).toEqual([true, false, false]);
    expect(isSettings({ ...DEFAULT_SETTINGS, display: { framing: "auto" } })).toBe(false);
  });
});

describe("保存データの正規化", () => {
  it("ts-store-normalize-login: login の鍵が在る古い保存データは、正規化の後に型ガードを通り、login を持たない", () => {
    const normalized = normalizeStoreJson({ ...fullStore, login: legacyLogin });
    expect({ valid: isStoreData(normalized), hasLogin: hasKey(normalized, "login") }).toEqual({ valid: true, hasLogin: false });
  });

  it("ts-store-normalize-display: settings に display が無い古い保存データは、正規化で既定の画角（auto）が入る", () => {
    const normalized = normalizeStoreJson({ ...fullStore, settings: settingsWithoutDisplay });
    expect(normalized).toHaveProperty(["settings", "display"], DEFAULT_SETTINGS.display);
  });

  it("tsh-store-compat-model: display に model の無い古い保存データは、model が DEFAULT_MODEL になり、framing と version は変わらない", () => {
    const legacy: Json = { ...fullStore, settings: { ...fullStore.settings, display: { framing: "chest" } } };
    const normalized = storeOrNull(normalizeStoreJson(legacy));
    expect(normalized?.settings.display).toEqual({ framing: "chest", model: DEFAULT_MODEL });
    expect(normalized?.version).toBe(1);
    const withoutDisplay = storeOrNull(normalizeStoreJson({ ...fullStore, settings: settingsWithoutDisplay }));
    expect(withoutDisplay?.settings.display.model).toEqual(DEFAULT_MODEL);
  });

  it("tsh-store-compat-model: display に model が在る保存データは、補いで変わらず、形が合わない model は補わずに型ガードを通らない", () => {
    const userModel = { source: "user", id: "my-model" };
    const withModel = (model: Json): Json => ({ ...fullStore, settings: { ...fullStore.settings, display: { framing: "chest", model } } });
    expect(storeOrNull(normalizeStoreJson(withModel(userModel)))?.settings.display.model).toEqual(userModel);
    expect(isStoreData(normalizeStoreJson(withModel({ source: "user", id: "../x" })))).toBe(false);
  });

  it("ts-store-normalize-keep: 正規化は、いまの形の保存データを変えず、引数を書き換えない", () => {
    const legacyBefore = structuredClone(legacyStore);
    normalizeStoreJson(legacyStore);
    expect([normalizeStoreJson(fullStore), legacyStore]).toEqual([fullStore, legacyBefore]);
  });

  it("ts-store-todos-missing: todos の鍵が無い保存データは、空の todos を補って型ガードを通る", () => {
    const withoutTodos = omitKey(fullStore, "todos");
    const normalized = normalizeStoreJson(withoutTodos);
    expect(isStoreData(normalized)).toBe(true);
    expect(storeOrNull(normalized)?.todos).toEqual([]);
  });

  it("ts-store-requests-left: requests の鍵と回収キューの request のエントリは取り除かれ、answer と message のエントリは残る", () => {
    const withRequests = {
      ...fullStore,
      requests: legacyRequests,
      orca: { ...fullStore.orca, outbox: [legacyRequestEntry, ...fullStore.orca.outbox] },
    };
    const normalized = normalizeStoreJson(withRequests);
    const outbox = storeOrNull(normalized)?.orca.outbox;
    expect(outbox?.map((entry) => entry.kind)).toEqual(["answer", "answer", "message"]);
    expect(hasKey(normalized, "requests")).toBe(false);
  });

  it("ts-store-settings-fill: botName と irodori が無い設定は既定値を補って型ガードを通り、ほかの設定の値は変わらない", () => {
    const old = { ...fullStore, settings: settingsWithoutOrcaAdditions };
    const normalized = normalizeStoreJson(old);
    expect(storeOrNull(normalized)?.settings).toEqual({
      ...old.settings,
      orca: { ...old.settings.orca, botName: "" },
      voice: { ...old.settings.voice, irodori: DEFAULT_SETTINGS.voice.irodori },
    });
  });

  it("ts-store-compat: settings.mcp に port の鍵を持つ保存データは、正規化で port が取り除かれ、型ガードを通る（退避されない）", () => {
    const legacy: Json = { ...fullStore, settings: { ...fullStore.settings, mcp: { enabled: true, port: 47821 } } };
    const normalized = normalizeStoreJson(legacy);
    expect(isStoreData(normalizeStoreJson(legacy))).toBe(true);
    expect(storeOrNull(normalized)?.settings.mcp).toEqual({ enabled: true });
  });

  it("ts-store-still-corrupt: 補いを当てても形が合わない保存データ（todos が配列でない・todo の sentAt の型が違う）は型ガードを通らない", () => {
    const brokenTodos = { ...fullStore, todos: "none" };
    const brokenSentAt = { ...fullStore, todos: [{ ...fullStore.todos[0], sentAt: 1 }] };
    const verdicts = [fullStore, brokenTodos, brokenSentAt].map((store) => isStoreData(normalizeStoreJson(store)));
    expect(verdicts).toEqual([true, false, false]);
  });
});

describe("IPC の引数の型ガード", () => {
  it("ts-guard-ipc: 未知の op の変更と、未知の kind のきっかけは通らない", () => {
    expect([isStoreMutation({ op: "drop" }), isSpeechTrigger({ kind: "x" })]).toEqual([false, false]);
  });

  it.each(validMutations.map((mutation) => [mutation.op, mutation] as const))("変更 %s は契約の型どおりなら通る", (_op, mutation) => {
    expect(isStoreMutation(mutation)).toBe(true);
  });

  it.each(validTriggers.map((trigger) => [trigger.kind, trigger] as const))("きっかけ %s は契約の型どおりなら通る", (_kind, trigger) => {
    expect(isSpeechTrigger(trigger)).toBe(true);
  });

  it("文字列の欄は FIELD_CHAR_LIMITS の文字数ちょうどまで通り、1 文字多いと通らない", () => {
    const addWithTitle = (length: number) => ({
      op: "schedule.add",
      date: "2026-12-15",
      time: "09:00",
      title: "あ".repeat(length),
      category: "私用",
    });
    expect([isStoreMutation(addWithTitle(FIELD_CHAR_LIMITS.title)), isStoreMutation(addWithTitle(FIELD_CHAR_LIMITS.title + 1))]).toEqual([
      true,
      false,
    ]);
  });

  it("欄の型が違う変更・きっかけは通らない", () => {
    expect([isStoreMutation({ op: "schedule.toggle", id: 1 }), isSpeechTrigger({ kind: "panel-open", panel: "unknown-panel" })]).toEqual([
      false,
      false,
    ]);
  });

  it("ts-ipc-todo-guards: todo.add・todo.toggle・todo.delete の引数は型ガードを通る", () => {
    const accepted = [
      isStoreMutation({ op: "todo.add", title: "牛乳を買う", memo: "" }),
      isStoreMutation({ op: "todo.toggle", id: "td1" }),
      isStoreMutation({ op: "todo.delete", id: "td1" }),
    ];
    expect(accepted).toEqual([true, true, true]);
  });

  it("todo.add の題と todo.toggle・todo.delete の id は、欄が欠けるか型が違えば通らない", () => {
    const rejected = [
      { op: "todo.add", memo: "" },
      { op: "todo.add", title: "牛乳を買う" },
      { op: "todo.add", title: 1, memo: "" },
      { op: "todo.toggle" },
      { op: "todo.delete", id: 1 },
    ];
    expect(rejected.map(isStoreMutation)).toEqual(rejected.map(() => false));
  });

  it("todo.add の題は FIELD_CHAR_LIMITS.title、メモは FIELD_CHAR_LIMITS.memo の文字数ちょうどまで通り、1 文字多いと通らない", () => {
    const add = (titleLength: number, memoLength: number) => ({
      op: "todo.add",
      title: "あ".repeat(titleLength),
      memo: "あ".repeat(memoLength),
    });
    const verdicts = [
      add(FIELD_CHAR_LIMITS.title, FIELD_CHAR_LIMITS.memo),
      add(FIELD_CHAR_LIMITS.title + 1, FIELD_CHAR_LIMITS.memo),
      add(FIELD_CHAR_LIMITS.title, FIELD_CHAR_LIMITS.memo + 1),
    ].map(isStoreMutation);
    expect(verdicts).toEqual([true, false, false]);
  });

  it("ts-ipc-internal-rejected: 内部の操作と、消した操作は、画面からの変更として型ガードを通らない", () => {
    const internalOps = [
      { op: "outbox.chat", chatId: "c1", text: "こんにちは" },
      { op: "outbox.answer", questionId: "q1", selected: [0], freeText: null },
      { op: "question.mark-answered", questionId: "q1" },
      { op: "todo.mark-sent", id: "td1" },
      { op: "orca.mirror", mirror: { items: [], questions: [], tasks: null, chats: null, transcripts: [] } },
    ];
    const removedOps = [
      { op: "request.create", title: "依頼", kind: "実装", priority: "中", detail: "詳細", chatId: null },
      { op: "question.answer", questionId: "q1", selected: [0], freeText: null },
      { op: "chat.send", chatId: "c1", text: "こんにちは" },
    ];
    const passed = [...internalOps, ...removedOps].filter((mutation) => isStoreMutation(mutation));
    expect(passed).toEqual([]);
  });

  it("ts-ipc-request-limits: orca:send-chat の本文は FIELD_CHAR_LIMITS.text で、place:lookup-postal は FIELD_CHAR_LIMITS.postal で、ちょうどまで通り 1 文字多いと通らない", () => {
    const sendChat = (length: number) => ({ chatId: "c1", text: "あ".repeat(length) });
    const lookup = (length: number) => ({ postal: "1".repeat(length) });
    expect([
      isOrcaSendChatRequest(sendChat(FIELD_CHAR_LIMITS.text)),
      isOrcaSendChatRequest(sendChat(FIELD_CHAR_LIMITS.text + 1)),
      isPostalLookupRequest(lookup(FIELD_CHAR_LIMITS.postal)),
      isPostalLookupRequest(lookup(FIELD_CHAR_LIMITS.postal + 1)),
    ]).toEqual([true, false, true, false]);
  });

  const requestGuardCases: readonly {
    readonly name: string;
    readonly guard: (value: unknown) => boolean;
    readonly valid: readonly unknown[];
    readonly invalid: readonly unknown[];
  }[] = [
    {
      name: "isOrcaSendChatRequest",
      guard: isOrcaSendChatRequest,
      valid: [{ chatId: "c1", text: "こんにちは" }],
      invalid: [{ chatId: "c1" }, { text: "こんにちは" }, { chatId: 1, text: "こんにちは" }, null],
    },
    {
      name: "isOrcaAnswerRequest",
      guard: isOrcaAnswerRequest,
      valid: [
        { questionId: "q1", selected: [0], freeText: null },
        { questionId: "q1", selected: [], freeText: "自由記述" },
      ],
      invalid: [{ questionId: "q1", selected: [0] }, { questionId: "q1", selected: "0", freeText: null }, { questionId: "q1", selected: [0], freeText: 1 }],
    },
    {
      name: "isOrcaSendTodoRequest",
      guard: isOrcaSendTodoRequest,
      valid: [{ todoId: "td1" }],
      invalid: [{}, { todoId: 1 }, { id: "td1" }],
    },
    {
      name: "isOrcaWatchChatRequest",
      guard: isOrcaWatchChatRequest,
      valid: [{ chatId: "c1" }, { chatId: null }],
      invalid: [{}, { chatId: 1 }],
    },
    {
      name: "isPostalLookupRequest",
      guard: isPostalLookupRequest,
      valid: [{ postal: "100-0001" }],
      invalid: [{}, { postal: 1000001 }],
    },
  ];

  it.each(requestGuardCases)("$name は契約の型どおりの引数を通し、欄が欠けるか型が違う引数を通さない", ({ guard, valid, invalid }) => {
    expect([valid.map((value) => guard(value)), invalid.map((value) => guard(value))]).toEqual([valid.map(() => true), invalid.map(() => false)]);
  });

  it("tm-ipc-no-login: login.claim の操作と、fall・login-claimed のきっかけは型ガードを通らない", () => {
    expect([isStoreMutation({ op: "login.claim" }), isSpeechTrigger({ kind: "fall" }), isSpeechTrigger({ kind: "login-claimed" })]).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("tm-ipc-weather-open: weather-open のきっかけは型ガードを通り、消したパネル（weather・login）の panel-open は通らない", () => {
    expect([
      isSpeechTrigger({ kind: "weather-open" }),
      isSpeechTrigger({ kind: "panel-open", panel: "weather" }),
      isSpeechTrigger({ kind: "panel-open", panel: "login" }),
    ]).toEqual([true, false, false]);
  });
});

describe("音声の一覧の読み取り", () => {
  const voiceEntry = (lineId: string) => ({ lineId, textSha256: "ab".repeat(32), speakerStyleId: 1, file: `voice/${lineId}.wav` });

  const voiceManifestOf = (lineIds: readonly string[]) => ({ version: 1, engine: "aivis", entries: lineIds.map(voiceEntry) });

  it("契約の型どおりの音声の一覧は、そのまま返る", () => {
    const manifest: VoiceManifest = {
      version: 1,
      engine: "aivis",
      entries: [
        { lineId: "greet-morning", textSha256: "ab".repeat(32), speakerStyleId: 1, file: "voice/greet-morning.wav" },
        { lineId: "tap-1", textSha256: "cd".repeat(32), speakerStyleId: 1, file: "voice/tap-1.wav" },
      ],
    };
    expect(parseVoiceManifest(manifest)).toEqual(manifest);
  });

  it("ts-voice-unknown-line: 音声の一覧は、台帳に無い lineId のエントリだけを捨て、残りを返す", () => {
    const withLoginEntry = voiceManifestOf(["login-claimed", "tap-1"]);
    expect(parseVoiceManifest(withLoginEntry)?.entries.map((entry) => entry.lineId)).toEqual(["tap-1"]);
  });

  it("ts-voice-invalid: 形の合わない音声の一覧は null", () => {
    const unknownEngine = { ...voiceManifestOf(["tap-1"]), engine: "unknown-engine" };
    expect([parseVoiceManifest({ entries: 1 }), parseVoiceManifest(unknownEngine)]).toEqual([null, null]);
  });
});

describe("リグの定義の型ガード", () => {
  const readModelJson = (file: string) =>
    JSON.parse(readFileSync(join(bundledAssetRoot, MODEL_CATALOG.builtinDir, DEFAULT_MODEL.id, file), "utf8"));

  const meta: ModelMetaJson = readModelJson(MODEL_FILES.meta);
  const front: FrontRigJson = readModelJson(MODEL_FILES.front);
  const side: SideRigJson = readModelJson(MODEL_FILES.side);

  const withFirstPart = (change: (part: FrontPartJson) => unknown) => ({
    ...front,
    parts: front.parts.map((part, index) => (index === 0 ? change(part) : part)),
  });

  const withFirstSidePart = (change: (part: SidePartJson) => unknown) => ({
    ...side,
    parts: side.parts.map((part, index) => (index === 0 ? change(part) : part)),
  });

  it("ts-rig-guard-ng: parts が配列でない・bounds の欠け・pivot が 2 要素でない定義は型ガードを通らない", () => {
    const broken = [
      { ...front, parts: "none" },
      withFirstPart((part) => omitKey(part, "bounds")),
      withFirstPart((part) => ({ ...part, pivot: [1, 2, 3] })),
    ];
    expect(broken.map(isFrontRigJson)).toEqual([false, false, false]);
  });

  it("ts-rig-guard-optional: 型に無い鍵と、型どおりの任意の欄と、一部の鍵だけの layout は型ガードを通る", () => {
    const accepted = [
      { ...front, extra: "x" },
      withFirstPart((part) => ({ ...part, extra: 1 })),
      withFirstPart((part) => ({ ...part, image: "back_hair.png", visible: false, opacity: 0.5, clipBy: "body_inner", peek: "clip", brow: false })),
    ];
    const acceptedSide = [
      { ...side, extra: "x" },
      withFirstSidePart((part) => ({ ...part, extra: 1 })),
      withFirstSidePart((part) => ({ ...part, image: "side_arm.png", visible: false, shade: 0.5, leftOnly: true, bend: { swayGain: 1, velGain: 1, pow: 1 } })),
    ];
    const acceptedMeta = [
      { schema: 1, displayName: "A" },
      { ...meta, layout: { peek: { clipY: 331 } } },
      { ...meta, layout: { hit: { front: { maxY: { waist: 755 } } } } },
      { ...meta, extra: 1 },
    ];
    expect([acceptedMeta.map(isModelMetaJson), accepted.map(isFrontRigJson), acceptedSide.map(isSideRigJson)]).toEqual([
      acceptedMeta.map(() => true),
      accepted.map(() => true),
      acceptedSide.map(() => true),
    ]);
  });

  it.each([
    { name: "opacity が数でない", candidate: withFirstPart((part) => ({ ...part, opacity: "1" })) },
    { name: "visible が真偽値でない", candidate: withFirstPart((part) => ({ ...part, visible: 1 })) },
    { name: "anchor が列挙に無い", candidate: withFirstPart((part) => ({ ...part, anchor: "feet" })) },
    { name: "hair に tipSpring が無い", candidate: withFirstPart((part) => ({ ...part, hair: omitKey({ ...part.hair }, "tipSpring") })) },
    { name: "hair に bendSpring の鍵が無い", candidate: withFirstPart((part) => ({ ...part, hair: omitKey({ ...part.hair }, "bendSpring") })) },
    { name: "parallax に有限でない数がある", candidate: withFirstPart((part) => ({ ...part, parallax: { x: [0, Number.POSITIVE_INFINITY], y: [0, 0] } })) },
    { name: "pivot に NaN がある", candidate: withFirstPart((part) => ({ ...part, pivot: [Number.NaN, 0] })) },
  ])("ts-rig-guard-front-fields: rig.json は、$name と通らない", ({ candidate }) => {
    expect(isFrontRigJson(candidate)).toBe(false);
  });

  it.each([
    { name: "bend に pow が無い", candidate: withFirstSidePart((part) => ({ ...part, bend: { swayGain: 1, velGain: 1 } })) },
    { name: "leftOnly が真偽値でない", candidate: withFirstSidePart((part) => ({ ...part, leftOnly: "yes" })) },
    { name: "role が列挙に無い", candidate: withFirstSidePart((part) => ({ ...part, role: "tail" })) },
    { name: "shade が有限でない", candidate: withFirstSidePart((part) => ({ ...part, shade: Number.NaN })) },
  ])("ts-rig-guard-side-fields: side_rig.json は、$name と通らない", ({ candidate }) => {
    expect(isSideRigJson(candidate)).toBe(false);
  });

  it.each([
    { name: "displayName が空", candidate: { ...meta, displayName: "" } },
    { name: "displayName が上限より 1 文字長い", candidate: { ...meta, displayName: "あ".repeat(FIELD_CHAR_LIMITS.displayName + 1) } },
    { name: "layout がオブジェクトでない", candidate: { ...meta, layout: "none" } },
    { name: "layout.front.waist が数", candidate: { ...meta, layout: { front: { waist: 1 } } } },
    { name: "layout.hit.front.maxY がオブジェクトでない", candidate: { ...meta, layout: { hit: { front: { maxY: 755 } } } } },
    { name: "layout.side.heightRatio の値が数でない", candidate: { ...meta, layout: { side: { heightRatio: { waist: "0.6" } } } } },
    { name: "layout.peek.clipY が有限でない", candidate: { ...meta, layout: { peek: { clipY: Number.POSITIVE_INFINITY } } } },
  ])("ts-rig-guard-meta-fields: model.json は、$name と通らない", ({ candidate }) => {
    expect(isModelMetaJson(candidate)).toBe(false);
  });

  it("ts-rig-guard-display-name: displayName は FIELD_CHAR_LIMITS.displayName の文字数ちょうどまで通る", () => {
    expect(isModelMetaJson({ ...meta, displayName: "あ".repeat(FIELD_CHAR_LIMITS.displayName) })).toBe(true);
  });
});
