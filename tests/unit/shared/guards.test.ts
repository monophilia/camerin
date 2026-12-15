import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ASSET_PATHS, DEFAULT_SETTINGS, EMPTY_STORE, FIELD_CHAR_LIMITS, STORE_LIMITS } from "../../../src/contract/types";
import type {
  ChatMessage,
  Json,
  OrcaChat,
  OrcaItem,
  RigManifest,
  RigPartSpec,
  ScheduleItem,
  SideRigManifest,
  SpeechTrigger,
  StoreData,
  StoreMutation,
  VoiceManifest,
} from "../../../src/contract/types";
import { isSpeechTrigger, isStoreMutation } from "../../../src/shared/guards/ipc";
import { isRigManifest, isSideRigManifest } from "../../../src/shared/guards/rig";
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
  requests: [
    { id: "r1", title: "依頼", kind: "実装", priority: "高", detail: "詳細", createdAt: AT, status: "open", claimedBy: null, replies: [] },
    {
      id: "r2",
      title: "依頼",
      kind: "調査",
      priority: "低",
      detail: "詳細",
      createdAt: AT,
      status: "claimed",
      claimedBy: "bot",
      replies: [{ at: AT, text: "了解" }],
    },
  ],
  settings: {
    voice: { enabled: false, volume: 0.5, engine: "aivis", enginePath: "/path/to/run", speakerStyleId: 3 },
    weather: { latitude: 35.68, longitude: 139.76, cityLabel: "東京" },
    news: { feedUrls: ["https://example.com/feed.xml"] },
    mcp: { enabled: true, port: 47821 },
    orca: { appPath: "/Applications/Orca.app" },
    display: { framing: "waist" },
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
      { id: "o1", kind: "request", state: "queued", createdAt: AT, requestId: "r1", chatId: null, title: "依頼", requestKind: "デザイン", priority: "中", detail: "詳細" },
      { id: "o2", kind: "request", state: "pulled", createdAt: AT, requestId: "r2", chatId: "c1", title: "依頼", requestKind: "その他", priority: "中", detail: "詳細" },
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
  { op: "request.create", title: "依頼", kind: "実装", priority: "中", detail: "詳細", chatId: null },
  { op: "request.create", title: "依頼", kind: "調査", priority: "低", detail: "詳細", chatId: "c1" },
  { op: "question.answer", questionId: "q1", selected: [0], freeText: null },
  { op: "question.answer", questionId: "q1", selected: [], freeText: "自由記述" },
  { op: "chat.send", chatId: "c1", text: "こんにちは" },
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
  { kind: "request-created", requestId: "r1" },
  { kind: "request-replied", requestId: "r1" },
  { kind: "notice", noticeId: "no1" },
  { kind: "question-asked", questionId: "q1" },
  { kind: "chat-replied", chatId: "c1" },
];

const legacyLogin = { streakDays: 3, lastClaimDate: "2026-12-14" };

const settingsWithoutDisplay = {
  voice: fullStore.settings.voice,
  weather: fullStore.settings.weather,
  news: fullStore.settings.news,
  mcp: fullStore.settings.mcp,
  orca: fullStore.settings.orca,
};

const hasKey = (value: Json, key: string): boolean => typeof value === "object" && value !== null && Object.hasOwn(value, key);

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
    const wrongType = { ...DEFAULT_SETTINGS, mcp: { enabled: "yes", port: 47821 } };
    expect([isSettings(DEFAULT_SETTINGS), isSettings(wrongType)]).toEqual([true, false]);
  });

  const settingsWith = (section: "voice" | "weather" | "mcp", patch: object): unknown => ({
    ...DEFAULT_SETTINGS,
    [section]: { ...DEFAULT_SETTINGS[section], ...patch },
  });

  it.each([
    { field: "mcp.port", section: "mcp", key: "port", accepted: [1, 65535], rejected: [0, 65536, 47821.5] },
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
    const outOfRange = settingsWith("mcp", { port: 65536 });
    expect([isStoreMutation({ op: "settings.update", settings: DEFAULT_SETTINGS }), isStoreMutation({ op: "settings.update", settings: outOfRange })]).toEqual([
      true,
      false,
    ]);
  });

  it("ts-settings-framing: display.framing が 3 つの値のどれでもない設定は型ガードを通らない", () => {
    expect(isSettings({ ...DEFAULT_SETTINGS, display: { framing: "full" } })).toBe(false);
  });
});

describe("保存データの正規化", () => {
  it("ts-store-normalize-login: login の鍵が在る古い保存データは、正規化の後に型ガードを通り、login を持たない", () => {
    const normalized = normalizeStoreJson({ ...fullStore, login: legacyLogin });
    expect({ valid: isStoreData(normalized), hasLogin: hasKey(normalized, "login") }).toEqual({ valid: true, hasLogin: false });
  });

  it("ts-store-normalize-display: settings に display が無い古い保存データは、正規化で既定の画角（auto）が入る", () => {
    const normalized = normalizeStoreJson({ ...fullStore, settings: settingsWithoutDisplay });
    expect(normalized).toHaveProperty(["settings", "display"], { framing: "auto" });
  });

  it("ts-store-normalize-keep: 正規化は、いまの形の保存データを変えず、引数を書き換えない", () => {
    const legacy = { ...fullStore, login: legacyLogin, settings: settingsWithoutDisplay };
    const legacyBefore = structuredClone(legacy);
    normalizeStoreJson(legacy);
    expect([normalizeStoreJson(fullStore), legacy]).toEqual([fullStore, legacyBefore]);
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
  const readRigJson = (path: string) => JSON.parse(readFileSync(join(bundledAssetRoot, path), "utf8"));

  const front: RigManifest = readRigJson(ASSET_PATHS.rig);
  const side: SideRigManifest = readRigJson(ASSET_PATHS.sideRig);

  const omitKey = (record: object, key: string) => Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));

  const withFirstPart = (change: (part: RigPartSpec) => unknown) => ({
    ...front,
    parts: front.parts.map((part, index) => (index === 0 ? change(part) : part)),
  });

  it("ts-rig-guard-ok: assets/rig の rig.json と side_rig.json は型ガードを通る（型に無い鍵が在っても通る）", () => {
    expect([isRigManifest(front), isSideRigManifest(side)]).toEqual([true, true]);
  });

  it("ts-rig-guard-ng: parts が配列でない・bounds の欠け・pivot が 2 要素でない定義は型ガードを通らない", () => {
    const broken = [
      { ...front, parts: "none" },
      withFirstPart((part) => omitKey(part, "bounds")),
      withFirstPart((part) => ({ ...part, pivot: [1, 2, 3] })),
    ];
    expect(broken.map(isRigManifest)).toEqual([false, false, false]);
  });
});
