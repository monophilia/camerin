import { describe, expect, it } from "vitest";
import {
  DEFAULT_ROOM_LAYOUT,
  DEFAULT_SETTINGS,
  EMPTY_STORE,
  FIELD_CHAR_LIMITS,
  NAVIGATION,
  STORE_LIMITS,
} from "../../../src/contract/types";
import type {
  ChatMessage,
  Json,
  OrcaChat,
  OrcaItem,
  ScheduleItem,
  SpeechTrigger,
  StoreData,
  StoreMutation,
  VoiceManifest,
} from "../../../src/contract/types";
import { isSpeechTrigger, isStoreMutation } from "../../../src/shared/guards/ipc";
import { isRoomLayout, isVoiceManifest, parseRoomLayout } from "../../../src/shared/guards/layout";
import { isSettings, isStoreData } from "../../../src/shared/guards/store";

const AT = "2026-12-15T09:00:00+09:00";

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
  login: { streakDays: 3, lastClaimDate: "2026-12-14" },
  settings: {
    voice: { enabled: false, volume: 0.5, engine: "aivis", enginePath: "/path/to/run", speakerStyleId: 3 },
    weather: { latitude: 35.68, longitude: 139.76, cityLabel: "東京" },
    news: { feedUrls: ["https://example.com/feed.xml"] },
    mcp: { enabled: true, port: 47821 },
    orca: { appPath: "/Applications/Orca.app" },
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
  { op: "login.claim" },
  { op: "news.ingest-rss", items: [{ title: "見出し", url: "https://example.com/a", publishedAt: AT, tag: "tech" }] },
  { op: "settings.update", settings: DEFAULT_SETTINGS },
];

const validTriggers: readonly SpeechTrigger[] = [
  { kind: "greeting" },
  { kind: "tap" },
  { kind: "fall" },
  { kind: "panel-open", panel: "schedule" },
  { kind: "news-reaction", newsId: "n1" },
  { kind: "request-created", requestId: "r1" },
  { kind: "request-replied", requestId: "r1" },
  { kind: "login-claimed" },
  { kind: "notice", noticeId: "no1" },
  { kind: "question-asked", questionId: "q1" },
  { kind: "chat-replied", chatId: "c1" },
];

const layoutJson = (): Json => JSON.parse(JSON.stringify(DEFAULT_ROOM_LAYOUT));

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
});

describe("部屋の配置と音声の一覧の型ガード", () => {
  it("ts-guard-layout-ok: DEFAULT_ROOM_LAYOUT を JSON にして読み戻すと通る", () => {
    expect(parseRoomLayout(JSON.parse(JSON.stringify(DEFAULT_ROOM_LAYOUT))).ok).toBe(true);
  });

  it("ts-guard-layout-unknown: 未知のインタラクションの種類、未知のクリップ名、上限を超えるグリッドは layout-invalid", () => {
    const unknownInteraction: Json = {
      ...DEFAULT_ROOM_LAYOUT,
      nodes: DEFAULT_ROOM_LAYOUT.nodes.map((node) => ({
        ...node,
        interactions: node.interactions.map((interaction) => ({ ...interaction, type: "stand" })),
      })),
    };
    const unknownClip: Json = {
      ...DEFAULT_ROOM_LAYOUT,
      peekSpots: DEFAULT_ROOM_LAYOUT.peekSpots.map((spot) => ({ ...spot, clip: "dance" })),
    };
    const overGrid: Json = {
      ...DEFAULT_ROOM_LAYOUT,
      grid: { ...DEFAULT_ROOM_LAYOUT.grid, cols: NAVIGATION.maxCols + 1 },
    };
    const results = [unknownInteraction, unknownClip, overGrid].map(parseRoomLayout);
    expect(results.map((r) => (r.ok ? "ok" : r.code))).toEqual(["layout-invalid", "layout-invalid", "layout-invalid"]);
  });

  it("経由地がセルの中心から外れた配置は layout-invalid", () => {
    const offCenter: Json = {
      ...DEFAULT_ROOM_LAYOUT,
      waypoints: DEFAULT_ROOM_LAYOUT.waypoints.map((waypoint) => ({ ...waypoint, x: waypoint.x + NAVIGATION.cellSizeM / 2 })),
    };
    expect([parseRoomLayout(layoutJson()).ok, isRoomLayout(offCenter)]).toEqual([true, false]);
  });

  it("音声の一覧は契約の型どおりなら通り、未知のセリフの ID があれば通らない", () => {
    const manifest: VoiceManifest = {
      version: 1,
      engine: "aivis",
      entries: [{ lineId: "greet-morning", textSha256: "ab".repeat(32), speakerStyleId: 1, file: "voice/greet-morning.wav" }],
    };
    const unknownLine = { ...manifest, entries: [{ ...manifest.entries[0], lineId: "unknown-line" }] };
    expect([isVoiceManifest(manifest), isVoiceManifest(unknownLine)]).toEqual([true, false]);
  });
});
