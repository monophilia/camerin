import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, EMPTY_STORE, FIELD_CHAR_LIMITS, STORE_LIMITS } from "../../../src/contract/types";
import type {
  ChatMessage,
  NewsItem,
  OrcaChat,
  OrcaItem,
  OrcaMirror,
  OrcaNotice,
  OrcaQuestion,
  OrcaTask,
  OutboxEntry,
  OutboxState,
  Result,
  RssNewsInput,
  ScheduleItem,
  Settings,
  StoreData,
  StoreFailure,
  StoreInternalOp,
  StoreMutation,
  TodoItem,
} from "../../../src/contract/types";
import { ackOutbox, pullOutbox } from "../../../src/main/services/outbox";
import { TODO_BOUND, appendBounded } from "../../../src/main/services/store-lists";
import { applyInternalOp, applyMirror, applyMutation } from "../../../src/main/services/store-reducer";
import { isStoreData } from "../../../src/shared/guards/store";

const AT = "2026-12-15T09:00:00+09:00";
const now = new Date(2026, 11, 15, 10, 0, 0);
const later = new Date(2026, 11, 15, 11, 0, 0);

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

const internal = (store: StoreData, op: StoreInternalOp, at: Date = now): Result<StoreData, StoreFailure> =>
  applyInternalOp(store, op, at, newId);

const scheduleItem = (n: number): ScheduleItem => ({
  id: `s${n}`,
  date: "2026-12-15",
  time: "09:00",
  title: `予定${n}`,
  category: "私用",
  done: false,
});

const todoItem = (id: string, done: boolean): TodoItem => ({
  id,
  title: `やること${id}`,
  memo: "",
  done,
  createdAt: AT,
  sentAt: null,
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

const answerOf = (questionId: string, selected: readonly number[], freeText: string | null): StoreInternalOp => ({
  op: "outbox.answer",
  questionId,
  selected,
  freeText,
});

const markAnswered = (questionId: string): StoreInternalOp => ({ op: "question.mark-answered", questionId });

const addSchedule = (title: string): StoreMutation => ({
  op: "schedule.add",
  date: "2026-12-15",
  time: "10:00",
  title,
  category: "私用",
});

const addTodo = (title: string, memo: string): StoreMutation => ({ op: "todo.add", title, memo });

const sendTo = (chatId: string, text: string): StoreInternalOp => ({ op: "outbox.chat", chatId, text });

const rss = (n: number, publishedAt: string): RssNewsInput => ({
  title: `RSS見出し${n}`,
  url: `https://example.com/rss/${n}`,
  publishedAt,
  tag: "tech",
});

const orcaItem = (number: number): OrcaItem => ({
  number,
  title: `item${number}`,
  description: "",
  doneMeans: "",
  status: "in-progress",
  chatId: null,
  updatedAt: AT,
});

const orcaTask = (id: string): OrcaTask => ({ id, title: `task${id}`, state: "running", itemNumber: null, agent: null, updatedAt: AT });

const orcaChat = (id: string): OrcaChat => ({
  id,
  title: id,
  state: "idle",
  isHome: id === "home",
  summary: null,
  lastActivityAt: AT,
});

const chatMessage = (chatId: string, text: string): ChatMessage => ({ id: `${chatId}:${text}`, chatId, role: "bot", text, at: AT });

const cliQuestion = (id: string, patch: Partial<OrcaQuestion> = {}): OrcaQuestion => question({ id, itemNumber: 7, ...patch });

const mirrorOf = (patch: Partial<OrcaMirror>): OrcaMirror => ({
  items: [],
  questions: [],
  tasks: null,
  chats: null,
  transcripts: [],
  ...patch,
});

const mirrorOp = (mirror: OrcaMirror): StoreInternalOp => ({ op: "orca.mirror", mirror });

const messageLabels = (store: StoreData): readonly string[] => store.orca.messages.map((message) => `${message.chatId}:${message.text}`);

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

  it("tm-todo-add: todo.add は、前後の空白を除いた題とメモで、done false・sentAt null の Todo を末尾に足す", () => {
    const next = unwrap(applyMutation(withStore({ todos: [todoItem("a", false)] }), addTodo("  牛乳を買う ", " 低脂肪\n"), now, newId));

    expect(next.todos.at(-1)).toEqual({
      id: expect.any(String),
      title: "牛乳を買う",
      memo: "低脂肪",
      done: false,
      createdAt: now.toISOString(),
      sentAt: null,
    });
    expect([next.todos.map((todo) => todo.id).slice(0, 1), isStoreData(next)]).toEqual([["a"], true]);
  });

  it("tm-todo-add: 題とメモは FIELD_LIMIT_RULE の切り方で上限に収め、サロゲートペアを割らない", () => {
    const surrogateTail = `${"あ".repeat(FIELD_CHAR_LIMITS.title - 1)}😀`;
    const next = unwrap(applyMutation(EMPTY_STORE, addTodo(surrogateTail, "a".repeat(FIELD_CHAR_LIMITS.memo + 1)), now, newId));

    expect([next.todos[0]?.title.length, next.todos[0]?.memo.length, isStoreData(next)]).toEqual([
      FIELD_CHAR_LIMITS.title - 1,
      FIELD_CHAR_LIMITS.memo,
      true,
    ]);
  });

  it("tm-todo-empty: 題が空白だけの todo.add は store-invalid-input で、保存データは変わらない", () => {
    const store = withStore({ todos: [todoItem("a", false)] });

    const result = applyMutation(store, addTodo(" \t\n ", "メモ"), now, newId);

    expect(result).toEqual({ ok: false, code: "store-invalid-input" });
    expect(store.todos).toEqual([todoItem("a", false)]);
  });

  it("tm-todo-toggle-delete: todo.toggle は done を反転し、todo.delete はその Todo だけを取り除く", () => {
    const store = withStore({ todos: [todoItem("a", false), todoItem("b", false)] });

    const toggled = unwrap(applyMutation(store, { op: "todo.toggle", id: "a" }, now, newId));
    const deleted = unwrap(applyMutation(store, { op: "todo.delete", id: "a" }, now, newId));
    const toggledBack = unwrap(applyMutation(toggled, { op: "todo.toggle", id: "a" }, now, newId));

    expect([toggled.todos[0]?.done, deleted.todos.map((todo) => todo.id)]).toEqual([true, ["b"]]);
    expect([toggled.todos[1]?.done, toggledBack.todos[0]?.done]).toEqual([false, false]);
  });

  it("tm-todo-limit: 上限を 2 件にした時、完了済みが在れば古い完了済みを捨てて足し、完了済みが無ければ store-limit-exceeded", () => {
    const bound = { ...TODO_BOUND, limit: 2 };
    const added = todoItem("new", false);

    const withDone = appendBounded([todoItem("a", false), todoItem("b", true)], added, bound);
    const withoutDone = appendBounded([todoItem("a", false), todoItem("b", false)], added, bound);

    expect([withDone.ok, withoutDone]).toEqual([true, { ok: false, code: "store-limit-exceeded" }]);
    expect(withDone.ok ? withDone.value.map((todo) => todo.id) : []).toEqual(["a", "new"]);
  });

  it("tm-todo-limit: todo.add は STORE_LIMITS.todos を上限にし、完了済みが無ければ store-limit-exceeded で保存データを変えない", () => {
    const doneAt = (n: number): boolean => n === 3 || n === 7;
    const withDoneStore = withStore({ todos: range(STORE_LIMITS.todos).map((n) => todoItem(`t${n}`, doneAt(n))) });
    const withoutDoneStore = withStore({ todos: range(STORE_LIMITS.todos).map((n) => todoItem(`t${n}`, false)) });

    const withDone = applyMutation(withDoneStore, addTodo("新しい", ""), now, newId);
    const withoutDone = applyMutation(withoutDoneStore, addTodo("新しい", ""), now, newId);

    expect([withDone.ok && withDone.value.todos.length, withoutDone]).toEqual([
      STORE_LIMITS.todos,
      { ok: false, code: "store-limit-exceeded" },
    ]);
    const ids = withDone.ok ? withDone.value.todos.map((todo) => todo.id) : [];
    expect([ids.includes("t3"), ids.includes("t7")]).toEqual([false, true]);
  });

  it("tm-todo-missing: 無い id への todo.toggle・todo.delete・todo.mark-sent は store-not-found", () => {
    const store = withStore({ todos: [todoItem("a", false)] });

    const codes = [
      codeOf(applyMutation(store, { op: "todo.toggle", id: "none" }, now, newId)),
      codeOf(applyMutation(store, { op: "todo.delete", id: "none" }, now, newId)),
      codeOf(internal(store, { op: "todo.mark-sent", id: "none" })),
    ];

    expect(codes).toEqual(["store-not-found", "store-not-found", "store-not-found"]);
  });

  it("tm-todo-mark-sent: todo.mark-sent は sentAt をいまの時刻にし、送り直すと新しい時刻になる", () => {
    const store = withStore({ todos: [todoItem("a", false)] });

    const first = unwrap(internal(store, { op: "todo.mark-sent", id: "a" }, now));
    const second = unwrap(internal(first, { op: "todo.mark-sent", id: "a" }, later));

    expect([first.todos[0]?.sentAt, second.todos[0]?.sentAt]).toEqual([now.toISOString(), later.toISOString()]);
    expect([second.todos[0]?.done, second.todos[0]?.title]).toEqual([false, "やることa"]);
  });

  it("tm-internal-outbox: outbox.chat は会話に user のメッセージを足して回収キューへ message を積み、outbox.answer は質問を回答済みにして answer を積む", () => {
    const asked = question({});
    const store = withOrca({ chats: [chat], questions: [asked] });

    const next = unwrap(internal(unwrap(internal(store, sendTo("c1", "お願いします"))), answerOf("q1", [1], null)));

    expect(next.orca.outbox.map((entry) => entry.kind)).toEqual(["message", "answer"]);
    expect(next.orca.messages.map((m) => [m.chatId, m.role, m.text])).toEqual([["c1", "user", "お願いします"]]);
    expect(next.orca.outbox[0]).toEqual(
      expect.objectContaining({ state: "queued", chatId: "c1", messageId: next.orca.messages[0]?.id, text: "お願いします" }),
    );
    expect(next.orca.outbox[1]).toEqual(
      expect.objectContaining({ state: "queued", questionId: "q1", askedAt: asked.askedAt, selected: [1], freeText: null }),
    );
    expect(next.orca.questions.map((q) => q.answered)).toEqual([true]);
    expect(isStoreData(next)).toBe(true);
  });

  it("tm-mark-answered: question.mark-answered は質問を回答済みにし、回収キューへ何も積まない", () => {
    const next = unwrap(internal(withOrca({ questions: [question({})] }), markAnswered("q1")));

    expect({ answered: next.orca.questions[0]?.answered, outbox: next.orca.outbox.length }).toEqual({ answered: true, outbox: 0 });
  });

  it("tm-mark-answered-conflict: 回答済みの質問への question.mark-answered と outbox.answer は store-conflict、範囲外の添字の outbox.answer は store-invalid-input", () => {
    const store = withOrca({ questions: [question({ id: "done", answered: true }), question({ id: "open" })] });

    const codes = [
      codeOf(internal(store, markAnswered("done"))),
      codeOf(internal(store, answerOf("done", [0], null))),
      codeOf(internal(store, answerOf("open", [3], null))),
    ];

    expect(codes).toEqual(["store-conflict", "store-conflict", "store-invalid-input"]);
    expect([store.orca.outbox.length, store.orca.questions.map((q) => q.answered)]).toEqual([0, [true, false]]);
  });

  it("tm-outbox-kinds: pull_outbox と ack_outbox は answer と message だけを扱い、ack-answer は回答済みの質問を取り除く", () => {
    const asked = question({});
    const answered = unwrap(internal(withOrca({ chats: [chat], questions: [asked] }), answerOf("q1", [0], null)));
    const queued = unwrap(internal(answered, sendTo("c1", "お願いします")));

    const pulled = pullOutbox(queued, 50);
    const acked = ackOutbox(pulled.store, pulled.entries.map((entry) => entry.id));

    expect(pulled.entries.map((entry) => entry.kind)).toEqual(["answer", "message"]);
    expect([acked.acked, acked.store.orca.questions.length, acked.store.orca.outbox.map((entry) => entry.state)]).toEqual([
      2,
      0,
      ["acked", "acked"],
    ]);
  });

  it("質問に回答すると、質問が回答済みになり、回収キューに、質問の askedAt・選択・自由入力が積まれる", () => {
    const asked = question({});
    const answered = unwrap(internal(withOrca({ questions: [asked] }), answerOf("q1", [1], null)));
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
      internal(store, answerOf("single", [0, 1], null)),
      internal(store, answerOf("free", [], null)),
      internal(store, answerOf("closed", [0], "補足")),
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
    const outOfRange = internal(store, answerOf("single", [3], null));
    const duplicated = internal(store, answerOf("multi", [1, 1], null));
    expect([codeOf(outOfRange), codeOf(duplicated)]).toEqual(["store-invalid-input", "store-invalid-input"]);
  });

  it("選択の添字が options の範囲内で重複が無ければ、回収キューに積まれる", () => {
    const store = withOrca({
      questions: [question({ id: "single" }), question({ id: "multi", multi: true })],
    });
    const single = unwrap(internal(store, answerOf("single", [0], null)));
    const multi = unwrap(internal(store, answerOf("multi", [0, 2], null)));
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
    const result = internal(withOrca({ questions: [target] }), answerOf("q1", selected, freeText));
    expect(codeOf(result)).toBe(expected);
  });

  it("無いチャット・無い質問・無い通知は store-not-found、回答済みの質問への回答は store-conflict", () => {
    const store = withOrca({ chats: [chat], questions: [question({ answered: true })], notices: [notice(1, false)] });
    expect([
      codeOf(internal(store, sendTo("none", "こんにちは"))),
      codeOf(internal(store, answerOf("none", [0], null))),
      codeOf(applyMutation(store, { op: "notice.read", id: "none" }, now, newId)),
      codeOf(internal(store, answerOf("q1", [0], null))),
    ]).toEqual(["store-not-found", "store-not-found", "store-not-found", "store-conflict"]);
  });

  it("チャットに送ると、user のメッセージが入り、回収キューに message が積まれる", () => {
    const sent = unwrap(internal(withOrca({ chats: [chat] }), sendTo("c1", "お願いします")));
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

  it("メッセージが上限ちょうどのチャットに送ると、古いものが 1 件捨てられ、結果は保存データの型ガードを通る", () => {
    const store = withOrca({ chats: [chat], messages: range(STORE_LIMITS.messagesPerChat).map(botMessage) });
    const sent = unwrap(internal(store, sendTo("c1", "お願いします")));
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

    const withAcked = internal(withAckedStore, sendTo("c1", "お願いします"));
    const withoutAcked = internal(withoutAckedStore, sendTo("c1", "お願いします"));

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

  it("tm-reducer-settings-display: settings.update は、display.framing を含めて設定を置き換える", () => {
    const chest: Settings = { ...DEFAULT_SETTINGS, display: { ...DEFAULT_SETTINGS.display, framing: "chest" } };

    const next = unwrap(applyMutation(EMPTY_STORE, { op: "settings.update", settings: chest }, now, newId));

    expect(next.settings.display.framing).toBe("chest");
    expect(next.settings).toEqual(chest);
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

describe("store-reducer: orca.mirror", () => {
  const sampleMirror = (): OrcaMirror =>
    mirrorOf({
      items: [orcaItem(7)],
      questions: [cliQuestion("cli:7:e2:0")],
      tasks: [orcaTask("t1")],
      chats: [orcaChat("home"), orcaChat("c2")],
      transcripts: [{ chatId: "home", messages: [chatMessage("home", "new")] }],
    });

  it("tm-mirror-replace: items は写しで置き換え、tasks と chats は写しが null なら前のまま、null でなければ置き換える", () => {
    const before = withOrca({
      items: [orcaItem(1), orcaItem(2)],
      tasks: [orcaTask("t1")],
      chats: [orcaChat("home"), orcaChat("c1")],
    });

    const next = unwrap(internal(before, mirrorOp(mirrorOf({ items: [orcaItem(7)], chats: [orcaChat("home"), orcaChat("c2")] }))));

    expect({
      items: next.orca.items.map((item) => item.number),
      tasks: next.orca.tasks,
      chats: next.orca.chats.map((chat) => chat.id),
    }).toEqual({ items: [7], tasks: before.orca.tasks, chats: ["home", "c2"] });
  });

  it("tm-mirror-replace: tasks が null でなければ置き換え、chats が null なら前のまま。items が空なら items は空になる", () => {
    const before = withOrca({
      items: [orcaItem(1)],
      tasks: [orcaTask("t1")],
      chats: [orcaChat("home"), orcaChat("c1")],
    });

    const next = unwrap(internal(before, mirrorOp(mirrorOf({ tasks: [orcaTask("t9")] }))));

    expect({
      items: next.orca.items,
      tasks: next.orca.tasks.map((task) => task.id),
      chats: next.orca.chats.map((chat) => chat.id),
    }).toEqual({ items: [], tasks: ["t9"], chats: ["home", "c1"] });
  });

  it("tm-mirror-replace: notices・outbox と orca の外の欄には触れず、結果は保存データの型ガードを通る", () => {
    const before = withOrca({ chats: [chat], notices: [notice(1, false)], outbox: [messageEntry(1, "queued")] });

    const next = unwrap(internal(before, mirrorOp(mirrorOf({ items: [orcaItem(7)] }))));

    expect(next.orca.notices).toBe(before.orca.notices);
    expect(next.orca.outbox).toBe(before.orca.outbox);
    expect([next.schedule, next.news, next.todos, next.settings]).toEqual([
      before.schedule,
      before.news,
      before.todos,
      before.settings,
    ]);
    expect(isStoreData(next)).toBe(true);
  });

  it("tm-mirror-keeps-mcp-questions: MCP の質問（itemNumber が null のものを含む）を残し、写しに無くなった CLI の質問を取り除く", () => {
    const before = withOrca({
      questions: [
        question({ id: "q-mcp-null", itemNumber: null }),
        cliQuestion("cli:3:e1:0", { itemNumber: 3 }),
        question({ id: "q-mcp-item", itemNumber: 5 }),
      ],
    });

    const next = unwrap(internal(before, mirrorOp(mirrorOf({ questions: [cliQuestion("cli:7:e2:0")] }))));

    expect(next.orca.questions.map((question) => question.id)).toEqual(["q-mcp-null", "q-mcp-item", "cli:7:e2:0"]);
    expect(next.orca.questions.slice(0, 2)).toEqual([before.orca.questions[0], before.orca.questions[2]]);
  });

  it("tm-mirror-keeps-answered: 回答済みにした CLI の質問は、同じ id が写しに未回答で返っても回答済みのままで、写しに無い質問は取り除く", () => {
    const before = withOrca({
      questions: [
        cliQuestion("cli:7:e2:0", { answered: true }),
        cliQuestion("cli:7:e2:1"),
        cliQuestion("cli:8:e3:0", { itemNumber: 8, answered: true }),
      ],
    });

    const next = unwrap(internal(before, mirrorOp(mirrorOf({ questions: [cliQuestion("cli:7:e2:0"), cliQuestion("cli:7:e2:1")] }))));

    expect(next.orca.questions.find((question) => question.id === "cli:7:e2:0")?.answered).toBe(true);
    expect(next.orca.questions.map((question) => [question.id, question.answered])).toEqual([
      ["cli:7:e2:0", true],
      ["cli:7:e2:1", false],
    ]);
  });

  it("tm-mirror-same-ref: 同じ内容の写しをもう一度反映すると、同じ参照の保存データを返す", () => {
    const seed = withOrca({ questions: [question({ id: "q-mcp", itemNumber: null })], notices: [notice(1, false)] });
    const before = unwrap(internal(seed, mirrorOp(sampleMirror())));

    const next = unwrap(internal(before, mirrorOp(sampleMirror())));

    expect(before).not.toBe(seed);
    expect(next).toBe(before);
  });

  it("tm-mirror-same-ref: 回答済みを引き継いだ結果が前と同じ内容なら、同じ参照を返す", () => {
    const before = withOrca({
      items: [orcaItem(7)],
      questions: [cliQuestion("cli:7:e2:0", { answered: true })],
      tasks: [orcaTask("t1")],
      chats: [orcaChat("home"), orcaChat("c2")],
      messages: [chatMessage("home", "new")],
    });

    const next = unwrap(internal(before, mirrorOp(sampleMirror())));

    expect(next).toBe(before);
  });

  it("tm-mirror-same-ref: tasks と chats が null で、items・質問・会話も前と同じ内容なら、同じ参照を返す", () => {
    const before = withOrca({
      items: [orcaItem(7)],
      tasks: [orcaTask("t1")],
      chats: [chat],
      questions: [question({ id: "q-mcp", itemNumber: null })],
      messages: [botMessage(1), botMessage(2)],
    });

    const next = unwrap(internal(before, mirrorOp(mirrorOf({ items: [orcaItem(7)] }))));

    expect(next).toBe(before);
  });

  it("tm-mirror-store-messages: 写しの transcripts に在るチャットの会話を置き換え、無いチャットの会話は前のまま、chats から消えたチャットの会話は取り除く", () => {
    const before = withOrca({
      chats: [orcaChat("home"), orcaChat("c2"), orcaChat("c3")],
      messages: [chatMessage("home", "old"), chatMessage("c2", "old"), chatMessage("c3", "bye")],
    });
    const mirror = mirrorOf({
      chats: [orcaChat("home"), orcaChat("c2")],
      transcripts: [
        { chatId: "home", messages: [chatMessage("home", "new")] },
        { chatId: "gone", messages: [chatMessage("gone", "ghost")] },
      ],
    });

    const next = unwrap(internal(before, mirrorOp(mirror)));

    expect(messageLabels(next)).toEqual(["home:new", "c2:old"]);
    expect(isStoreData(next)).toBe(true);
  });

  it("tm-mirror-store-messages: chats が null の時は、前の chats に在るチャットの分だけ会話を置き換え、前の chats に無いチャットの会話は足さない", () => {
    const before = withOrca({
      chats: [orcaChat("home"), orcaChat("c2")],
      messages: [chatMessage("c2", "old"), chatMessage("home", "old")],
    });
    const mirror = mirrorOf({
      transcripts: [
        { chatId: "home", messages: [chatMessage("home", "new")] },
        { chatId: "gone", messages: [chatMessage("gone", "ghost")] },
      ],
    });

    const next = unwrap(internal(before, mirrorOp(mirror)));

    expect(messageLabels(next)).toEqual(["home:new", "c2:old"]);
    expect(isStoreData(next)).toBe(true);
  });

  it("tm-questions-limit: MCP の質問をすべて残し、写しの質問を先頭から上限に収まるだけ足す", () => {
    const before = withOrca({
      questions: [question({ id: "q-mcp-1", itemNumber: null }), question({ id: "q-mcp-2", itemNumber: 5 }), cliQuestion("cli:0:e0:0")],
    });
    const mirror = mirrorOf({
      questions: [cliQuestion("cli:1:e1:0"), cliQuestion("cli:1:e1:1"), cliQuestion("cli:2:e2:0")],
    });

    const next = applyMirror(before, mirror, 3);

    expect(next.orca.questions.map((question) => question.id)).toEqual(["q-mcp-1", "q-mcp-2", "cli:1:e1:0"]);
  });

  it("tm-questions-limit: orca.mirror は STORE_LIMITS.questions を上限にし、MCP の質問を先頭に残したまま収める", () => {
    const before = withOrca({ questions: [question({ id: "q-mcp", itemNumber: null })] });
    const mirrored = range(STORE_LIMITS.questions).map((n) => cliQuestion(`cli:${n}:e1:0`));

    const next = unwrap(internal(before, mirrorOp(mirrorOf({ questions: mirrored }))));

    expect([next.orca.questions.length, next.orca.questions[0]?.id, next.orca.questions.at(-1)?.id, isStoreData(next)]).toEqual([
      STORE_LIMITS.questions,
      "q-mcp",
      `cli:${STORE_LIMITS.questions - 1}:e1:0`,
      true,
    ]);
  });
});
