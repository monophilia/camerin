import { describe, expect, it } from "vitest";
import {
  EMPTY_STORE,
  QUESTION_EVENTS,
  QUESTION_STATES,
  QUESTION_TRANSITIONS,
  REQUEST_EVENTS,
  REQUEST_STATES,
  REQUEST_TRANSITIONS,
  STORE_LIMITS,
} from "../../../src/contract/types";
import type {
  ChatMessage,
  ItemStatus,
  McpToolInputs,
  NewsItem,
  OrcaChat,
  OrcaCommand,
  OrcaCommandOutput,
  OrcaData,
  OrcaItem,
  OrcaNotice,
  OrcaQuestion,
  OrcaTask,
  OutboxEntry,
  OutboxState,
  QuestionEvent,
  QuestionState,
  RequestEvent,
  RequestItem,
  RequestReply,
  RequestState,
  RequestStatus,
  Result,
  ScheduleItem,
  StoreData,
  StoreFailure,
} from "../../../src/contract/types";
import { applyOrcaCommand } from "../../../src/main/services/orca-sync";
import { ackOutbox, pullOutbox } from "../../../src/main/services/outbox";
import { applyMutation } from "../../../src/main/services/store-reducer";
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

type Applied = Result<{ readonly store: StoreData; readonly output: OrcaCommandOutput }, StoreFailure>;

const run = (store: StoreData, command: OrcaCommand, at: Date = now): Applied => applyOrcaCommand(store, command, at, newId);

const unwrap = (result: Applied): { readonly store: StoreData; readonly output: OrcaCommandOutput } => {
  if (!result.ok) throw new Error(`ok を期待したが ${result.code}`);
  return result.value;
};

const unwrapStore = (result: Result<StoreData, StoreFailure>): StoreData => {
  if (!result.ok) throw new Error(`ok を期待したが ${result.code}`);
  return result.value;
};

const storeOf = (result: Applied): Result<StoreData, StoreFailure> => (result.ok ? { ok: true, value: result.value.store } : result);

const range = (count: number): readonly number[] => Array.from({ length: count }, (_, index) => index + 1);

const withOrca = (orca: Partial<OrcaData>): StoreData => ({ ...EMPTY_STORE, orca: { ...EMPTY_STORE.orca, ...orca } });

const item = (number: number, status: ItemStatus, updatedAt: string = AT): OrcaItem => ({
  number,
  title: `item${number}`,
  description: "説明",
  doneMeans: "完了条件",
  status,
  chatId: null,
  updatedAt,
});

const task = (n: number): OrcaTask => ({ id: `t${n}`, title: `タスク${n}`, state: "running", itemNumber: null, agent: null, updatedAt: AT });

const OPTIONS: McpToolInputs["ask_question"]["options"] = [
  { label: "A", detail: null },
  { label: "B", detail: null },
];

const question = (patch: Partial<OrcaQuestion> = {}): OrcaQuestion => ({
  id: "q1",
  itemNumber: 3,
  text: "どう進めますか",
  options: OPTIONS,
  recommended: 0,
  multi: false,
  allowFreeText: false,
  askedAt: AT,
  answered: false,
  ...patch,
});

const askCommand = (patch: Partial<McpToolInputs["ask_question"]> = {}): OrcaCommand => ({
  tool: "ask_question",
  input: {
    id: "q1",
    itemNumber: 3,
    text: "新しい質問",
    options: OPTIONS,
    recommended: 0,
    multi: false,
    allowFreeText: false,
    ...patch,
  },
});

const chat = (n: number): OrcaChat => ({ id: `c${n}`, title: `チャット${n}`, state: "active", isHome: false, summary: null, lastActivityAt: AT });

const chatMessage = (chatId: string, text: string): ChatMessage => ({ id: `msg-${chatId}-${text}`, chatId, role: "bot", text, at: AT });

const request = (n: number, status: RequestStatus): RequestItem => ({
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

const requestEntry = (n: number, state: OutboxState): OutboxEntry => ({
  id: `o${n}`,
  kind: "request",
  state,
  createdAt: AT,
  requestId: `r${n}`,
  chatId: null,
  title: `依頼${n}`,
  requestKind: "実装",
  priority: "中",
  detail: "詳細",
});

const answerEntry = (n: number, questionId: string, askedAt: string, state: OutboxState): OutboxEntry => ({
  id: `o${n}`,
  kind: "answer",
  state,
  createdAt: AT,
  questionId,
  askedAt,
  itemNumber: 3,
  selected: [0],
  freeText: null,
});

const messageEntry = (n: number, state: OutboxState): OutboxEntry => ({
  id: `o${n}`,
  kind: "message",
  state,
  createdAt: AT,
  chatId: "c1",
  messageId: `m${n}`,
  text: "送信",
});

const scheduleItem = (n: number): ScheduleItem => ({ id: `s${n}`, date: "2026-12-15", time: "09:00", title: `予定${n}`, category: "私用", done: false });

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

const notice = (n: number): OrcaNotice => ({ id: `nt${n}`, kind: "info", title: `通知${n}`, body: null, itemNumber: null, createdAt: AT, read: false });

const reply = (n: number): RequestReply => ({ at: AT, text: `返信${n}` });

const answerMutation = (questionId: string): Parameters<typeof applyMutation>[1] => ({
  op: "question.answer",
  questionId,
  selected: [0],
  freeText: null,
});

const outboxIds = (store: StoreData): readonly string[] => store.orca.outbox.map((entry) => entry.id);

describe("orca-sync", () => {
  it("item の同期は全件を置き換え、needs-you・in-progress・waiting・planned の順に並べる", () => {
    const before = withOrca({ items: [item(9, "done")] });
    const synced = unwrap(
      run(before, {
        tool: "sync_items",
        input: { items: [item(1, "planned"), item(2, "waiting"), item(3, "needs-you"), item(4, "in-progress")] },
      }),
    );
    expect(synced.store.orca.items.map((i) => i.status)).toEqual(["needs-you", "in-progress", "waiting", "planned"]);
    expect(synced.output).toEqual({ count: 4 });

    const sameStatus = unwrap(
      run(before, {
        tool: "sync_items",
        input: {
          items: [item(5, "needs-you", "2026-12-15T09:00:00+09:00"), item(6, "needs-you", "2026-12-15T11:00:00+09:00")],
        },
      }),
    );
    expect(sameStatus.store.orca.items.map((i) => i.number)).toEqual([6, 5]);
  });

  it("同じ id の質問を出し直すと置き換わり、未回答に戻る", () => {
    const answered = withOrca({ questions: [question({ text: "古い質問", answered: true })] });
    const reasked = unwrap(run(answered, askCommand()));
    expect(reasked.store.orca.questions.map((q) => [q.id, q.text, q.answered])).toEqual([["q1", "新しい質問", false]]);
    expect(reasked.store.orca.questions[0]?.askedAt).toBe(now.toISOString());
    expect(reasked.output).toEqual({ id: "q1" });
  });

  it("選択肢 0 件で自由入力なしの質問、選択肢の外を指す推奨、Home が 2 件のチャットの同期は store-invalid-input", () => {
    const home = (n: number): OrcaChat => ({ ...chat(n), isHome: true });
    const results = [
      run(EMPTY_STORE, askCommand({ options: [], allowFreeText: false, recommended: null })),
      run(EMPTY_STORE, askCommand({ recommended: OPTIONS.length })),
      run(EMPTY_STORE, { tool: "sync_chats", input: { chats: [home(1), home(2)] } }),
    ];
    expect(results.map((r) => (r.ok ? "ok" : r.code))).toEqual([
      "store-invalid-input",
      "store-invalid-input",
      "store-invalid-input",
    ]);
  });

  it("チャットのメッセージは messagesPerChat 件を超えると古いものから捨てる", () => {
    const messages = Array.from({ length: STORE_LIMITS.messagesPerChat }, (_, index) => chatMessage("c1", `m${index}`));
    const posted = unwrap(
      run(withOrca({ chats: [chat(1)], messages }), { tool: "post_chat_message", input: { chatId: "c1", text: "新しい返事" } }),
    );
    const trimmed = posted.store.orca.messages;
    expect([trimmed.length, trimmed[0]?.text]).toEqual([STORE_LIMITS.messagesPerChat, "m1"]);
    expect([trimmed.at(-1)?.text, trimmed.at(-1)?.role]).toEqual(["新しい返事", "bot"]);
  });

  it("無い依頼への返信、無いチャットへの投稿、無い item のクローズは store-not-found", () => {
    const store: StoreData = { ...withOrca({ chats: [chat(1)], items: [item(1, "planned")] }), requests: [request(1, "open")] };
    const results = [
      run(store, { tool: "reply_request", input: { requestId: "none", text: "返信", done: false } }),
      run(store, { tool: "post_chat_message", input: { chatId: "none", text: "返事" } }),
      run(store, { tool: "close_item", input: { number: 99, status: "done" } }),
    ];
    expect(results.map((r) => (r.ok ? "ok" : r.code))).toEqual(["store-not-found", "store-not-found", "store-not-found"]);
  });

  it("依頼への返信が入り、done なら依頼が完了になる", () => {
    const store: StoreData = { ...EMPTY_STORE, requests: [request(1, "claimed")] };
    const replied = unwrap(run(store, { tool: "reply_request", input: { requestId: "r1", text: "完了しました", done: true } }));
    expect([replied.store.requests[0]?.replies.length, replied.store.requests[0]?.status]).toEqual([1, "done"]);
    expect(replied.store.requests[0]?.replies[0]).toEqual({ at: now.toISOString(), text: "完了しました" });
    expect(replied.output).toEqual({ requestId: "r1" });

    const open: StoreData = { ...EMPTY_STORE, requests: [request(1, "open")] };
    const midway = unwrap(run(open, { tool: "reply_request", input: { requestId: "r1", text: "途中経過", done: false } }));
    expect([midway.store.requests[0]?.replies.length, midway.store.requests[0]?.status]).toEqual([1, "open"]);
  });

  it("回収は queued を返して pulled にし、受領するまで同じものを返す。受領した後は返さない", () => {
    const store: StoreData = { ...withOrca({ outbox: [requestEntry(1, "queued")] }), requests: [request(1, "open")] };
    const first = pullOutbox(store, 50);
    const again = pullOutbox(first.store, 50);
    const afterAck = pullOutbox(ackOutbox(again.store, ["o1"]).store, 50);
    expect([first.entries.length, again.entries.length, afterAck.entries.length]).toEqual([1, 1, 0]);
    expect(first.store.orca.outbox.map((e) => e.state)).toEqual(["pulled"]);
  });

  it("依頼の受領で、依頼が claimed になる", () => {
    const store: StoreData = { ...withOrca({ outbox: [requestEntry(1, "pulled")] }), requests: [request(1, "open")] };
    const result = ackOutbox(store, ["o1"]);
    const acked = result.store;
    expect(acked.requests[0]?.status).toBe("claimed");
    expect([result.acked, acked.orca.outbox.map((e) => e.state)]).toEqual([1, ["acked"]]);
  });

  it("回収は limit 件までを古い順に返す", () => {
    const threeQueued = withOrca({ outbox: range(3).map((n) => messageEntry(n, "queued")) });
    expect(pullOutbox(threeQueued, 2).entries.map((e) => e.id)).toEqual(["o1", "o2"]);
    expect(pullOutbox(threeQueued, 2).store.orca.outbox.map((e) => e.state)).toEqual(["pulled", "pulled", "queued"]);
  });

  it("item を閉じると状態が done になり、その item の質問が、回答済みも含めて消える", () => {
    const store = withOrca({
      items: [item(3, "in-progress")],
      questions: [question({ id: "q1" }), question({ id: "q2", answered: true })],
    });
    const closed = unwrap(run(store, { tool: "close_item", input: { number: 3, status: "done" } }));
    expect([closed.store.orca.items[0]?.status, closed.store.orca.questions.length]).toEqual(["done", 0]);
    expect(closed.output).toEqual({ number: 3 });

    const mixed = withOrca({
      items: [item(3, "in-progress"), item(4, "in-progress")],
      questions: [
        question({ id: "q1", itemNumber: 3 }),
        question({ id: "q2", itemNumber: 4, answered: true }),
        question({ id: "q3", itemNumber: null }),
      ],
    });
    const canceled = unwrap(run(mixed, { tool: "close_item", input: { number: 3, status: "canceled" } }));
    expect(canceled.store.orca.questions.map((q) => q.id)).toEqual(["q2", "q3"]);
    expect(canceled.store.orca.items.map((i) => [i.number, i.status])).toEqual([
      [4, "in-progress"],
      [3, "canceled"],
    ]);
  });

  it("回答の受領で、その質問が保存データから消える。受領の前は回答済みとして残る", () => {
    const beforeAck = unwrapStore(applyMutation(withOrca({ questions: [question()] }), answerMutation("q1"), now, newId));
    const acked = ackOutbox(pullOutbox(beforeAck, 50).store, outboxIds(beforeAck));
    expect([beforeAck.orca.questions.map((q) => q.answered), acked.store.orca.questions.length]).toEqual([[true], 0]);
    expect(acked.store.orca.outbox.map((e) => e.state)).toEqual(["acked"]);
  });

  it("上限ちょうどの時の、新しい質問・新しい item・新しいタスクの追加は store-limit-exceeded。同じ ID の差し替えは通る", () => {
    const full = withOrca({
      items: range(STORE_LIMITS.items).map((n) => item(n, "planned")),
      tasks: range(STORE_LIMITS.tasks).map(task),
      questions: range(STORE_LIMITS.questions).map((n) => question({ id: `q${n}` })),
    });
    const replaced = run(full, { tool: "upsert_item", input: { item: { ...item(1, "planned"), title: "更新" } } });
    const results = [
      run(full, askCommand({ id: "new" })),
      run(full, { tool: "upsert_item", input: { item: item(STORE_LIMITS.items + 1, "planned") } }),
      run(full, { tool: "upsert_task", input: { task: task(STORE_LIMITS.tasks + 1) } }),
      replaced,
    ];
    expect(results.map((r) => (r.ok ? "ok" : r.code))).toEqual([
      "store-limit-exceeded",
      "store-limit-exceeded",
      "store-limit-exceeded",
      "ok",
    ]);
    const replacedItems = unwrap(replaced).store.orca.items;
    expect([replacedItems.length, replacedItems.find((i) => i.number === 1)?.title]).toEqual([STORE_LIMITS.items, "更新"]);
  });

  it("どのリストも上限ちょうどの保存データに、notify・post_chat_message・reply_request・add_news を当てた結果は、保存データの型ガードを通る", () => {
    const repliedRequest: RequestItem = { ...request(1, "open"), replies: range(STORE_LIMITS.repliesPerRequest).map(reply) };
    const base: StoreData = {
      ...EMPTY_STORE,
      schedule: range(STORE_LIMITS.schedule).map(scheduleItem),
      news: range(STORE_LIMITS.news).map(newsItem),
      requests: range(STORE_LIMITS.requests).map((n) => (n === 1 ? repliedRequest : request(n, "open"))),
      orca: {
        items: range(STORE_LIMITS.items).map((n) => item(n, "planned")),
        tasks: range(STORE_LIMITS.tasks).map(task),
        notices: range(STORE_LIMITS.notices).map(notice),
        questions: range(STORE_LIMITS.questions).map((n) => question({ id: `q${n}` })),
        chats: range(STORE_LIMITS.chats).map(chat),
        messages: range(STORE_LIMITS.messagesPerChat).map((n) => chatMessage("c1", `m${n}`)),
        outbox: range(STORE_LIMITS.outbox).map((n) => messageEntry(n, "queued")),
      },
    };
    expect(isStoreData(base)).toBe(true);

    const results = [
      run(base, { tool: "notify", input: { kind: "info", title: "お知らせ", body: null, itemNumber: null, speak: false } }),
      run(base, { tool: "post_chat_message", input: { chatId: "c1", text: "返事" } }),
      run(base, { tool: "reply_request", input: { requestId: "r1", text: "返信", done: false } }),
      run(base, { tool: "add_news", input: { title: "ニュース", summary: null, url: null, tag: "tech", reactionText: null } }),
    ];
    expect(results.map((r) => r.ok && isStoreData(r.value.store))).toEqual([true, true, true, true]);

    const stores = results.map((r) => unwrap(r).store);
    expect([
      [stores[0]?.orca.notices.length, stores[0]?.orca.notices.at(-1)?.title],
      [stores[1]?.orca.messages.length, stores[1]?.orca.messages.at(-1)?.text],
      [stores[2]?.requests[0]?.replies.length, stores[2]?.requests[0]?.replies.at(-1)?.text],
      [stores[3]?.news.length, stores[3]?.news.at(-1)?.title],
    ]).toEqual([
      [STORE_LIMITS.notices, "お知らせ"],
      [STORE_LIMITS.messagesPerChat, "返事"],
      [STORE_LIMITS.repliesPerRequest, "返信"],
      [STORE_LIMITS.news, "ニュース"],
    ]);
  });

  it("質問と依頼のどの状態にどの操作を当てても、結果の状態か失敗コードは QUESTION_TRANSITIONS・REQUEST_TRANSITIONS の表の値と同じ", () => {
    const questionStore = (state: QuestionState): StoreData =>
      withOrca({
        items: [item(3, "in-progress")],
        questions: state === "absent" ? [] : [question({ answered: state === "answered" })],
      });

    const questionStateOf = (store: StoreData): QuestionState => {
      const found = store.orca.questions.find((q) => q.id === "q1");
      return found === undefined ? "absent" : found.answered ? "answered" : "unanswered";
    };

    const applyQuestionEvent = (store: StoreData, event: QuestionEvent): Result<StoreData, StoreFailure> => {
      switch (event) {
        case "ask":
          return storeOf(run(store, askCommand()));
        case "answer":
          return applyMutation(store, answerMutation("q1"), now, newId);
        case "ack-answer":
          return {
            ok: true,
            value: ackOutbox({ ...store, orca: { ...store.orca, outbox: [answerEntry(1, "q1", AT, "queued")] } }, ["o1"]).store,
          };
        case "cancel":
          return storeOf(run(store, { tool: "cancel_question", input: { id: "q1" } }));
        case "close-item":
          return storeOf(run(store, { tool: "close_item", input: { number: 3, status: "done" } }));
      }
    };

    const requestStore = (state: RequestState): StoreData =>
      state === "absent" ? EMPTY_STORE : { ...EMPTY_STORE, requests: [request(1, state)] };

    const requestStateOf = (store: StoreData): RequestState => store.requests.find((r) => r.id === "r1")?.status ?? "absent";

    const applyRequestEvent = (store: StoreData, event: RequestEvent): Result<StoreData, StoreFailure> => {
      switch (event) {
        case "ack-request":
          return { ok: true, value: ackOutbox({ ...store, orca: { ...store.orca, outbox: [requestEntry(1, "queued")] } }, ["o1"]).store };
        case "reply":
          return storeOf(run(store, { tool: "reply_request", input: { requestId: "r1", text: "返信", done: false } }));
        case "reply-done":
          return storeOf(run(store, { tool: "reply_request", input: { requestId: "r1", text: "返信", done: true } }));
      }
    };

    const questionMismatches = QUESTION_STATES.flatMap((state) =>
      QUESTION_EVENTS.flatMap((event) => {
        const applied = applyQuestionEvent(questionStore(state), event);
        const observed = applied.ok ? questionStateOf(applied.value) : applied.code;
        const expected = QUESTION_TRANSITIONS[state][event];
        return observed === expected ? [] : [`question ${state} x ${event}: ${observed} / ${expected}`];
      }),
    );
    const requestMismatches = REQUEST_STATES.flatMap((state) =>
      REQUEST_EVENTS.flatMap((event) => {
        const applied = applyRequestEvent(requestStore(state), event);
        const observed = applied.ok ? requestStateOf(applied.value) : applied.code;
        const expected = REQUEST_TRANSITIONS[state][event];
        return observed === expected ? [] : [`request ${state} x ${event}: ${observed} / ${expected}`];
      }),
    );
    const mismatches = [...questionMismatches, ...requestMismatches];
    expect(mismatches).toEqual([]);
  });

  it("回答を回収した後に、時刻を進めて ask_question で同じ ID を出し直した質問は、先の回答を受領しても残る。出し直しが未回答の時も、回答済みの時も変わらない", () => {
    const answered = unwrapStore(applyMutation(withOrca({ questions: [question()] }), answerMutation("q1"), now, newId));
    const entryId = answered.orca.outbox[0]?.id ?? "";
    const pulled = pullOutbox(answered, 50).store;
    const reasked = unwrap(run(pulled, askCommand(), later)).store;
    expect(reasked.orca.questions.map((q) => [q.answered, q.askedAt])).toEqual([[false, later.toISOString()]]);
    const afterReask = ackOutbox(reasked, [entryId]);
    const reanswered = unwrapStore(applyMutation(reasked, answerMutation("q1"), later, newId));
    const afterReanswer = ackOutbox(reanswered, [entryId]);
    expect([
      afterReask.store.orca.questions.map((q) => q.answered),
      afterReanswer.store.orca.questions.map((q) => q.answered),
    ]).toEqual([[false], [true]]);
    expect([afterReask.acked, afterReanswer.acked]).toEqual([1, 1]);
  });

  it("返信で完了になった依頼は、その後に受領しても完了のまま。受領済みのエントリをもう一度受領しても変わらず、受領の件数は 0", () => {
    const store: StoreData = { ...withOrca({ outbox: [requestEntry(1, "pulled")] }), requests: [request(1, "open")] };
    const replied = unwrap(run(store, { tool: "reply_request", input: { requestId: "r1", text: "完了しました", done: true } })).store;
    const acked = ackOutbox(replied, ["o1"]);
    const again = ackOutbox(acked.store, ["o1"]);
    expect([acked.store.requests[0]?.status, again.store.requests[0]?.status, again.acked]).toEqual(["done", "done", 0]);
    expect(acked.acked).toBe(1);
  });

  const syncCases: readonly { readonly name: string; readonly limit: number; readonly command: (count: number) => OrcaCommand }[] = [
    {
      name: "sync_items",
      limit: STORE_LIMITS.items,
      command: (count) => ({ tool: "sync_items", input: { items: range(count).map((n) => item(n, "planned")) } }),
    },
    {
      name: "sync_tasks",
      limit: STORE_LIMITS.tasks,
      command: (count) => ({ tool: "sync_tasks", input: { tasks: range(count).map(task) } }),
    },
    {
      name: "sync_chats",
      limit: STORE_LIMITS.chats,
      command: (count) => ({ tool: "sync_chats", input: { chats: range(count).map(chat) } }),
    },
  ];

  it.each(syncCases)("$name は上限ちょうどの件数なら通り、上限 + 1 件は store-limit-exceeded", ({ limit, command }) => {
    const results = [run(EMPTY_STORE, command(limit)), run(EMPTY_STORE, command(limit + 1))];
    expect(results.map((r) => (r.ok ? "ok" : r.code))).toEqual(["ok", "store-limit-exceeded"]);
  });

  it("sync_chats で無くなったチャットのメッセージが取り除かれ、結果は保存データの型ガードを通る", () => {
    const store = withOrca({
      chats: [chat(1), chat(2)],
      messages: [chatMessage("c1", "m1"), chatMessage("c2", "m2"), chatMessage("c1", "m3")],
    });
    const synced = unwrap(run(store, { tool: "sync_chats", input: { chats: [chat(2)] } }));
    expect([synced.store.orca.messages.map((m) => m.chatId), isStoreData(synced.store)]).toEqual([["c2"], true]);
    expect(synced.output).toEqual({ count: 1 });
  });
});
