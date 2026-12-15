import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, EMPTY_STORE, FIELD_CHAR_LIMITS, STORE_LIMITS } from "../../../src/contract/types";
import type {
  ChatMessage,
  NewsItem,
  OrcaChat,
  OrcaNotice,
  OrcaQuestion,
  OutboxEntry,
  OutboxState,
  RequestItem,
  Result,
  RssNewsInput,
  ScheduleItem,
  Settings,
  StoreData,
  StoreFailure,
  StoreMutation,
} from "../../../src/contract/types";
import { applyMutation } from "../../../src/main/services/store-reducer";
import { isStoreData } from "../../../src/shared/guards/store";

const AT = "2026-12-15T09:00:00+09:00";
const now = new Date(2026, 11, 15, 10, 0, 0);

const makeNewId = (): (() => string) => {
  let count = 0;
  return () => {
    count += 1;
    return `id-${count}`;
  };
};
const newId = makeNewId();

const unwrap = (result: Result<StoreData, StoreFailure>): StoreData => {
  if (!result.ok) throw new Error(`ok を期待したが ${result.code}`);
  return result.value;
};

const codeOf = (result: Result<StoreData, StoreFailure>): string => (result.ok ? "ok" : result.code);

const range = (count: number): readonly number[] => Array.from({ length: count }, (_, index) => index + 1);

const withStore = (patch: Partial<StoreData>): StoreData => ({ ...EMPTY_STORE, ...patch });
const withOrca = (orca: Partial<StoreData["orca"]>): StoreData => ({ ...EMPTY_STORE, orca: { ...EMPTY_STORE.orca, ...orca } });

const scheduleItem = (n: number): ScheduleItem => ({
  id: `s${n}`,
  date: "2026-12-15",
  time: "09:00",
  title: `予定${n}`,
  category: "私用",
  done: false,
});

const requestItem = (n: number, status: RequestItem["status"]): RequestItem => ({
  id: `r${n}`,
  title: `依頼${n}`,
  kind: "実装",
  priority: "中",
  detail: "詳細",
  createdAt: AT,
  status,
  claimedBy: null,
  replies: [],
});

const newsItem = (n: number): NewsItem => ({
  id: `n${n}`,
  source: "rss",
  title: `見出し${n}`,
  summary: null,
  url: `https://example.com/old/${n}`,
  tag: "tech",
  publishedAt: AT,
  reactionText: null,
});

const chat: OrcaChat = { id: "c1", title: "相談", state: "active", isHome: false, summary: null, lastActivityAt: AT };

const botMessage = (n: number): ChatMessage => ({ id: `m${n}`, chatId: "c1", role: "bot", text: `返事${n}`, at: AT });

const messageEntry = (n: number, state: OutboxState): OutboxEntry => ({
  id: `o${n}`,
  kind: "message",
  state,
  createdAt: AT,
  chatId: "c1",
  messageId: `m${n}`,
  text: "送信",
});

const notice = (n: number, read: boolean): OrcaNotice => ({
  id: `n${n}`,
  kind: "info",
  title: `通知${n}`,
  body: null,
  itemNumber: null,
  createdAt: AT,
  read,
});

const question = (patch: Partial<OrcaQuestion>): OrcaQuestion => ({
  id: "q1",
  itemNumber: 3,
  text: "どう進めますか",
  options: [
    { label: "A", detail: null },
    { label: "B", detail: null },
    { label: "C", detail: null },
  ],
  recommended: 0,
  multi: false,
  allowFreeText: false,
  askedAt: AT,
  answered: false,
  ...patch,
});

const answerOf = (questionId: string, selected: readonly number[], freeText: string | null): StoreMutation => ({
  op: "question.answer",
  questionId,
  selected,
  freeText,
});

const addSchedule = (title: string): StoreMutation => ({
  op: "schedule.add",
  date: "2026-12-15",
  time: "10:00",
  title,
  category: "私用",
});

const createRequest: StoreMutation = {
  op: "request.create",
  title: "ロゴの調整",
  kind: "デザイン",
  priority: "高",
  detail: "余白を広げる",
  chatId: null,
};

const sendTo = (chatId: string, text: string): StoreMutation => ({ op: "chat.send", chatId, text });

const rss = (n: number, publishedAt: string): RssNewsInput => ({
  title: `RSS見出し${n}`,
  url: `https://example.com/rss/${n}`,
  publishedAt,
  tag: "tech",
});

describe("store-reducer", () => {
  it("予定を足し、完了にし、消す", () => {
    const afterAdd = unwrap(applyMutation(EMPTY_STORE, addSchedule("会議"), now, newId));
    expect(afterAdd.schedule.map((s) => s.title)).toEqual(["会議"]);

    const id = afterAdd.schedule[0]?.id ?? "";
    const toggled = unwrap(applyMutation(afterAdd, { op: "schedule.toggle", id }, now, newId));
    expect(toggled.schedule.map((s) => s.done)).toEqual([true]);

    const deleted = unwrap(applyMutation(toggled, { op: "schedule.delete", id }, now, newId));
    expect(deleted.schedule).toEqual([]);
  });

  it("無い ID の予定の切り替えは store-not-found", () => {
    const store = withStore({ schedule: [scheduleItem(1)] });
    expect(applyMutation(store, { op: "schedule.toggle", id: "none" }, now, newId)).toEqual({
      ok: false,
      code: "store-not-found",
    });
  });

  it("予定が上限ちょうどの時の追加は store-limit-exceeded", () => {
    const fullStore = withStore({ schedule: range(STORE_LIMITS.schedule).map(scheduleItem) });
    expect(applyMutation(fullStore, addSchedule("会議"), now, newId)).toEqual({ ok: false, code: "store-limit-exceeded" });
  });

  it("同じ日の 2 回目のログインの受け取りは store-conflict", () => {
    const first = unwrap(applyMutation(EMPTY_STORE, { op: "login.claim" }, new Date(2026, 11, 15, 9, 0), newId));
    const second = applyMutation(first, { op: "login.claim" }, new Date(2026, 11, 15, 21, 0), newId);
    expect(second).toEqual({ ok: false, code: "store-conflict" });
  });

  it("前日に続く受け取りは連続日数が 1 増え、1 日空くと 1 に戻る", () => {
    const claim: StoreMutation = { op: "login.claim" };
    const first = unwrap(applyMutation(EMPTY_STORE, claim, new Date(2026, 11, 14, 23, 59), newId));
    const nextDay = unwrap(applyMutation(first, claim, new Date(2026, 11, 15, 0, 1), newId));
    const afterGap = unwrap(applyMutation(nextDay, claim, new Date(2026, 11, 17, 9, 0), newId));
    expect([nextDay.login.streakDays, afterGap.login.streakDays]).toEqual([2, 1]);

    const overYear = unwrap(
      applyMutation(
        withStore({ login: { streakDays: 4, lastClaimDate: "2026-12-31" } }),
        claim,
        new Date(2027, 0, 1, 9, 0),
        newId,
      ),
    );
    expect(overYear.login).toEqual({ streakDays: 5, lastClaimDate: "2027-01-01" });
  });

  it("依頼を作ると、依頼が open で入り、回収キューに request が queued で積まれる", () => {
    const created = unwrap(applyMutation(EMPTY_STORE, createRequest, now, newId));
    expect(created.orca.outbox.map((e) => [e.kind, e.state])).toEqual([["request", "queued"]]);
    expect(created.requests.map((r) => [r.title, r.status])).toEqual([["ロゴの調整", "open"]]);
    expect(created.orca.outbox[0]).toEqual(
      expect.objectContaining({ requestId: created.requests[0]?.id, chatId: null, requestKind: "デザイン", priority: "高" }),
    );
    expect(isStoreData(created)).toBe(true);
  });

  it("orca.chats に在る chatId を送り先にした依頼は通り、回収キューの request にその chatId が入る", () => {
    const created = unwrap(applyMutation(withOrca({ chats: [chat] }), { ...createRequest, chatId: "c1" }, now, newId));
    expect(created.orca.outbox[0]).toEqual(expect.objectContaining({ kind: "request", state: "queued", chatId: "c1" }));
    expect(created.requests.map((r) => r.status)).toEqual(["open"]);
  });

  it("orca.chats に無い chatId を送り先にした依頼は store-not-found", () => {
    const store = withOrca({ chats: [chat] });
    const result = applyMutation(store, { ...createRequest, chatId: "gone" }, now, newId);
    expect(result).toEqual({ ok: false, code: "store-not-found" });
  });

  it("質問に回答すると、質問が回答済みになり、回収キューに、質問の askedAt・選択・自由入力が積まれる", () => {
    const asked = question({});
    const answered = unwrap(applyMutation(withOrca({ questions: [asked] }), answerOf("q1", [1], null), now, newId));
    expect(answered.orca.outbox[0]).toEqual(
      expect.objectContaining({ kind: "answer", questionId: "q1", askedAt: asked.askedAt, selected: [1], freeText: null }),
    );
    expect(answered.orca.outbox[0]?.state).toBe("queued");
    expect(answered.orca.questions.map((q) => q.answered)).toEqual([true]);
  });

  it("単一選択に 2 件の選択、選択なしで自由入力も空、自由入力なしの質問への自由入力は store-invalid-input", () => {
    const store = withOrca({
      questions: [
        question({ id: "single", multi: false, allowFreeText: true }),
        question({ id: "free", allowFreeText: true }),
        question({ id: "closed", allowFreeText: false }),
      ],
    });
    const results = [
      applyMutation(store, answerOf("single", [0, 1], null), now, newId),
      applyMutation(store, answerOf("free", [], null), now, newId),
      applyMutation(store, answerOf("closed", [0], "補足"), now, newId),
    ];
    expect(results.map((r) => (r.ok ? "ok" : r.code))).toEqual([
      "store-invalid-input",
      "store-invalid-input",
      "store-invalid-input",
    ]);
  });

  it("選択の添字が options の件数以上、または重複していると store-invalid-input で、回収キューに積まれない", () => {
    const store = withOrca({
      questions: [question({ id: "single" }), question({ id: "multi", multi: true })],
    });
    const outOfRange = applyMutation(store, answerOf("single", [3], null), now, newId);
    const duplicated = applyMutation(store, answerOf("multi", [1, 1], null), now, newId);
    expect([codeOf(outOfRange), codeOf(duplicated)]).toEqual(["store-invalid-input", "store-invalid-input"]);
  });

  it("選択の添字が options の範囲内で重複が無ければ、回収キューに積まれる", () => {
    const store = withOrca({
      questions: [question({ id: "single" }), question({ id: "multi", multi: true })],
    });
    const single = unwrap(applyMutation(store, answerOf("single", [0], null), now, newId));
    const multi = unwrap(applyMutation(store, answerOf("multi", [0, 2], null), now, newId));
    expect([single.orca.outbox[0], multi.orca.outbox[0]]).toEqual([
      expect.objectContaining({ kind: "answer", questionId: "single", selected: [0] }),
      expect.objectContaining({ kind: "answer", questionId: "multi", selected: [0, 2] }),
    ]);
  });

  it.each([
    { name: "負の添字", options: 3, selected: [-1], freeText: null, expected: "store-invalid-input" },
    { name: "整数でない添字", options: 3, selected: [1.5], freeText: null, expected: "store-invalid-input" },
    { name: "options が 0 件の質問への添字", options: 0, selected: [0], freeText: "自由入力", expected: "store-invalid-input" },
    { name: "options が 0 件で選択なし・自由入力あり", options: 0, selected: [], freeText: "自由入力", expected: "ok" },
  ])("選択の添字の境界: $name は $expected", ({ options, selected, freeText, expected }) => {
    const target = question({
      allowFreeText: true,
      recommended: null,
      options: Array.from({ length: options }, (_, index) => ({ label: `選択${index}`, detail: null })),
    });
    const result = applyMutation(withOrca({ questions: [target] }), answerOf("q1", selected, freeText), now, newId);
    expect(codeOf(result)).toBe(expected);
  });

  it("無いチャット・無い質問・無い通知は store-not-found、回答済みの質問への回答は store-conflict", () => {
    const store = withOrca({ chats: [chat], questions: [question({ answered: true })], notices: [notice(1, false)] });
    expect([
      codeOf(applyMutation(store, sendTo("none", "こんにちは"), now, newId)),
      codeOf(applyMutation(store, answerOf("none", [0], null), now, newId)),
      codeOf(applyMutation(store, { op: "notice.read", id: "none" }, now, newId)),
      codeOf(applyMutation(store, answerOf("q1", [0], null), now, newId)),
    ]).toEqual(["store-not-found", "store-not-found", "store-not-found", "store-conflict"]);
  });

  it("チャットに送ると、user のメッセージが入り、回収キューに message が積まれる", () => {
    const sent = unwrap(applyMutation(withOrca({ chats: [chat] }), sendTo("c1", "お願いします"), now, newId));
    expect(sent.orca.messages.map((m) => [m.chatId, m.role, m.text])).toEqual([["c1", "user", "お願いします"]]);
    expect(sent.orca.outbox.map((e) => [e.kind, e.state])).toEqual([["message", "queued"]]);
    expect(sent.orca.outbox[0]).toEqual(
      expect.objectContaining({ chatId: "c1", messageId: sent.orca.messages[0]?.id, text: "お願いします" }),
    );
  });

  it("通知を既読にすると未読が減り、すべて既読にすると 0 になる", () => {
    const store = withOrca({ notices: [notice(1, false), notice(2, false)] });
    const one = unwrap(applyMutation(store, { op: "notice.read", id: "n1" }, now, newId));
    const all = unwrap(applyMutation(store, { op: "notice.read-all" }, now, newId));
    expect([one.orca.notices.filter((n) => !n.read).length, all.orca.notices.filter((n) => !n.read).length]).toEqual([1, 0]);
  });

  it("依頼が上限の時の追加は、完了した依頼があれば古い完了を捨てて足し、無ければ store-limit-exceeded", () => {
    const statusAt = (n: number): RequestItem["status"] => (n === 3 || n === 7 ? "done" : "open");
    const withDoneStore = withStore({ requests: range(STORE_LIMITS.requests).map((n) => requestItem(n, statusAt(n))) });
    const withoutDoneStore = withStore({ requests: range(STORE_LIMITS.requests).map((n) => requestItem(n, "open")) });

    const withDone = applyMutation(withDoneStore, createRequest, now, newId);
    const withoutDone = applyMutation(withoutDoneStore, createRequest, now, newId);

    expect([withDone.ok && withDone.value.requests.length, withoutDone]).toEqual([
      STORE_LIMITS.requests,
      { ok: false, code: "store-limit-exceeded" },
    ]);
    const ids = withDone.ok ? withDone.value.requests.map((r) => r.id) : [];
    expect([ids.includes("r3"), ids.includes("r7")]).toEqual([false, true]);
  });

  it("メッセージが上限ちょうどのチャットに送ると、古いものが 1 件捨てられ、結果は保存データの型ガードを通る", () => {
    const store = withOrca({ chats: [chat], messages: range(STORE_LIMITS.messagesPerChat).map(botMessage) });
    const sent = unwrap(applyMutation(store, sendTo("c1", "お願いします"), now, newId));
    expect([sent.orca.messages.length, isStoreData(sent)]).toEqual([STORE_LIMITS.messagesPerChat, true]);
    expect([sent.orca.messages[0]?.id, sent.orca.messages.at(-1)?.text]).toEqual(["m2", "お願いします"]);
  });

  it("回収キューが上限の時の追加は、受領済みがあれば古い受領済みを捨てて積み、無ければ store-limit-exceeded", () => {
    const stateAt = (n: number): OutboxState => (n === 2 || n === 5 ? "acked" : n % 2 === 0 ? "pulled" : "queued");
    const withAckedStore = withOrca({ chats: [chat], outbox: range(STORE_LIMITS.outbox).map((n) => messageEntry(n, stateAt(n))) });
    const withoutAckedStore = withOrca({
      chats: [chat],
      outbox: range(STORE_LIMITS.outbox).map((n) => messageEntry(n, n % 2 === 0 ? "pulled" : "queued")),
    });

    const withAcked = applyMutation(withAckedStore, sendTo("c1", "お願いします"), now, newId);
    const withoutAcked = applyMutation(withoutAckedStore, sendTo("c1", "お願いします"), now, newId);

    expect([withAcked.ok && withAcked.value.orca.outbox.length, withoutAcked]).toEqual([
      STORE_LIMITS.outbox,
      { ok: false, code: "store-limit-exceeded" },
    ]);
    const ids = withAcked.ok ? withAcked.value.orca.outbox.map((e) => e.id) : [];
    expect([ids.includes("o2"), ids.includes("o5")]).toEqual([false, true]);
  });

  it("題が 120 文字の予定は足せ、121 文字は store-invalid-input", () => {
    const atLimit = applyMutation(EMPTY_STORE, addSchedule("あ".repeat(FIELD_CHAR_LIMITS.title)), now, newId);
    const overLimit = applyMutation(EMPTY_STORE, addSchedule("あ".repeat(FIELD_CHAR_LIMITS.title + 1)), now, newId);
    expect([atLimit.ok, overLimit]).toEqual([true, { ok: false, code: "store-invalid-input" }]);
  });

  it("RSS を取り込むと、公開日時の古い順に rss として入り、同じ url は足さず、上限を超えたら古いものから捨てる", () => {
    const ingest = (items: readonly RssNewsInput[]): StoreMutation => ({ op: "news.ingest-rss", items });
    const first = unwrap(
      applyMutation(
        EMPTY_STORE,
        ingest([rss(2, "2026-12-15T08:00:00.000Z"), rss(1, "2026-12-14T08:00:00.000Z")]),
        now,
        newId,
      ),
    );
    expect(first.news.map((n) => [n.title, n.source])).toEqual([
      ["RSS見出し1", "rss"],
      ["RSS見出し2", "rss"],
    ]);

    const again = unwrap(
      applyMutation(first, ingest([rss(1, "2026-12-14T08:00:00.000Z"), rss(3, "2026-12-15T09:00:00.000Z")]), now, newId),
    );
    expect(again.news.map((n) => n.title)).toEqual(["RSS見出し1", "RSS見出し2", "RSS見出し3"]);

    const full = withStore({ news: range(STORE_LIMITS.news).map(newsItem) });
    const overflowed = unwrap(applyMutation(full, ingest([rss(9, "2026-12-15T09:00:00.000Z")]), now, newId));
    expect([overflowed.news.length, overflowed.news[0]?.id, overflowed.news.at(-1)?.title]).toEqual([
      STORE_LIMITS.news,
      "n2",
      "RSS見出し9",
    ]);
    expect(isStoreData(overflowed)).toBe(true);
  });

  it("設定を更新でき、型に合わない設定は store-invalid-input", () => {
    const renamed = { ...DEFAULT_SETTINGS, weather: { ...DEFAULT_SETTINGS.weather, cityLabel: "大阪" } };
    const broken = { ...DEFAULT_SETTINGS, voice: { ...DEFAULT_SETTINGS.voice, volume: Number.NaN } };
    const updated = unwrap(applyMutation(EMPTY_STORE, { op: "settings.update", settings: renamed }, now, newId));
    expect([
      updated.settings.weather.cityLabel,
      applyMutation(EMPTY_STORE, { op: "settings.update", settings: broken }, now, newId),
    ]).toEqual(["大阪", { ok: false, code: "store-invalid-input" }]);
  });

  it("RSS の URL は上限ちょうどの件数なら更新でき、上限 + 1 件は store-limit-exceeded。件数が上限以内で形が誤っていれば store-invalid-input", () => {
    const withFeeds = (count: number): Settings => ({
      ...DEFAULT_SETTINGS,
      news: { feedUrls: range(count).map((n) => `https://example.com/feed/${n}`) },
    });
    const update = (settings: Settings): Result<StoreData, StoreFailure> =>
      applyMutation(EMPTY_STORE, { op: "settings.update", settings }, now, newId);
    const broken: Settings = { ...withFeeds(STORE_LIMITS.feedUrls), voice: { ...DEFAULT_SETTINGS.voice, volume: Number.NaN } };

    expect([
      update(withFeeds(STORE_LIMITS.feedUrls)).ok,
      update(withFeeds(STORE_LIMITS.feedUrls + 1)),
      update(broken),
    ]).toEqual([true, { ok: false, code: "store-limit-exceeded" }, { ok: false, code: "store-invalid-input" }]);
  });
});
