import { describe, expect, it } from "vitest";
import { EMPTY_ORCA, EMPTY_STORE } from "../../../src/contract/types";
import type {
  OrcaAnswerRequest,
  OrcaChat,
  OrcaCliFailure,
  OrcaCliPort,
  OrcaItem,
  OrcaQuestion,
  Result,
  StoreData,
  TodoItem,
} from "../../../src/contract/types";
import { createOrcaSend } from "../../../src/main/services/orca-send";
import { createStoreService } from "../../../src/main/services/store-service";
import { isStoreData } from "../../../src/shared/guards/store";

const NOW = "2026-12-15T00:00:00.000Z";
const AT = Date.parse(NOW);

const chat = (id: string, isHome: boolean): OrcaChat => ({
  id,
  title: `チャット${id}`,
  state: "active",
  isHome,
  summary: null,
  lastActivityAt: NOW,
});

const item = (chatId: string | null): OrcaItem => ({
  number: 7,
  title: "題",
  description: "",
  doneMeans: "",
  status: "needs-you",
  chatId,
  updatedAt: NOW,
});

const question = (patch: Partial<OrcaQuestion> = {}): OrcaQuestion => ({
  id: "cli:7:e1:0",
  itemNumber: 7,
  text: "どちら?",
  options: [
    { label: "案 A", detail: null },
    { label: "案 B", detail: null },
  ],
  recommended: null,
  multi: false,
  allowFreeText: true,
  askedAt: NOW,
  answered: false,
  ...patch,
});

const todo = (patch: Partial<TodoItem> = {}): TodoItem => ({
  id: "t1",
  title: "牛乳を買う",
  memo: "低脂肪",
  done: false,
  createdAt: NOW,
  sentAt: null,
  ...patch,
});

const unusedRead = async (): Promise<Result<never, OrcaCliFailure>> => ({ ok: false, code: "orca-cli-failed" });

type Options = {
  readonly cliOk?: boolean;
  readonly mcp?: boolean;
  readonly sendFails?: boolean;
  readonly chats?: readonly OrcaChat[];
  readonly items?: readonly OrcaItem[];
  readonly questions?: readonly OrcaQuestion[];
  readonly todos?: readonly TodoItem[];
};

const setup = async (options: Options = {}) => {
  const idRef = { current: 0 };
  const persisted: StoreData = {
    ...EMPTY_STORE,
    todos: options.todos ?? [todo()],
    orca: {
      ...EMPTY_ORCA,
      chats: options.chats ?? [chat("home", true), chat("c1", false)],
      items: options.items ?? [item("c1")],
      questions: options.questions ?? [question()],
    },
  };
  const store = createStoreService({
    read: async () => ({ ok: true, value: persisted }),
    write: async () => ({ ok: true, value: true }),
    validate: isStoreData,
    clock: { now: () => AT },
    newId: () => {
      idRef.current += 1;
      return `id${idRef.current}`;
    },
  });
  await store.load();
  const sent: [string, string][] = [];
  const polled: string[] = [];
  const cli: OrcaCliPort = {
    listBots: unusedRead,
    listChats: unusedRead,
    listItems: unusedRead,
    listWork: unusedRead,
    listAgents: unusedRead,
    readChat: unusedRead,
    sendChat: async (chatId, text) => {
      sent.push([chatId, text]);
      return options.sendFails === true ? { ok: false, code: "orca-cli-failed" } : { ok: true, value: true };
    },
  };
  const send = createOrcaSend({
    cli,
    store,
    link: { cliOk: () => options.cliOk ?? false, mcpConnected: () => options.mcp ?? false },
    sync: {
      notifySent: (chatId) => {
        polled.push(chatId);
      },
    },
  });
  return { send, store, sent, polled };
};

type Rig = Awaited<ReturnType<typeof setup>>;

const codeOf = (result: Result<true, string>): string => (result.ok ? "ok" : result.code);

const answeredOf = (rig: Rig, questionId: string): boolean | undefined =>
  rig.store.snapshot().orca.questions.find((entry) => entry.id === questionId)?.answered;

const sentAtOf = (rig: Rig): string | null | undefined => rig.store.snapshot().todos[0]?.sentAt;

const outboxKinds = (rig: Rig): readonly string[] => rig.store.snapshot().orca.outbox.map((entry) => entry.kind);

const answerOf = (patch: Partial<OrcaAnswerRequest> = {}): OrcaAnswerRequest => ({
  questionId: "cli:7:e1:0",
  selected: [0],
  freeText: null,
  ...patch,
});

describe("createOrcaSend.sendChat", () => {
  it("tm-send-cli: CLI が成功している時のチャットの送信は sendChat を呼び、回収キューへも会話へも足さず、読み直しを始める", async () => {
    const rig = await setup({ cliOk: true, mcp: true });
    const result = await rig.send.sendChat({ chatId: "c1", text: "こんにちは" });
    expect(result).toEqual({ ok: true, value: true });
    expect({ sent: rig.sent, outbox: rig.store.snapshot().orca.outbox.length, polled: rig.polled }).toEqual({
      sent: [["c1", "こんにちは"]],
      outbox: 0,
      polled: ["c1"],
    });
    expect(rig.store.snapshot().orca.messages).toEqual([]);
  });

  it("tm-send-mcp-fallback: CLI が成功しておらず MCP が接続中の時の送信は、回収キューへ message を積み、会話に足し、CLI を呼ばない", async () => {
    const rig = await setup({ mcp: true });
    const result = await rig.send.sendChat({ chatId: "c1", text: "こんにちは" });
    expect(result).toEqual({ ok: true, value: true });
    expect({ sent: rig.sent.length, kinds: outboxKinds(rig) }).toEqual({ sent: 0, kinds: ["message"] });
    expect(rig.store.snapshot().orca.messages.map((message) => [message.chatId, message.role, message.text])).toEqual([
      ["c1", "user", "こんにちは"],
    ]);
    expect(rig.polled).toEqual([]);
  });

  it("tm-send-unavailable: CLI も MCP も使えない時は orca-unavailable、保存データに無いチャットは orca-no-destination、sendChat の失敗は orca-send-failed。どれも保存データを変えない", async () => {
    const offline = await setup();
    const ghost = await setup({ cliOk: true });
    const broken = await setup({ cliOk: true, sendFails: true });
    const before = [offline, ghost, broken].map((rig) => rig.store.snapshot());
    const codes = [
      codeOf(await offline.send.sendChat({ chatId: "c1", text: "a" })),
      codeOf(await ghost.send.sendChat({ chatId: "nowhere", text: "a" })),
      codeOf(await broken.send.sendChat({ chatId: "c1", text: "a" })),
    ];
    expect(codes).toEqual(["orca-unavailable", "orca-no-destination", "orca-send-failed"]);
    expect([offline, ghost, broken].map((rig) => rig.store.snapshot())).toEqual(before);
    expect({ offline: offline.sent.length, ghost: ghost.sent.length, polled: [offline, ghost, broken].map((rig) => rig.polled) }).toEqual({
      offline: 0,
      ghost: 0,
      polled: [[], [], []],
    });
  });

  it("tm-send-unavailable: MCP の経路でも、保存データに無いチャットへの送信は orca-no-destination で、回収キューへ積まない", async () => {
    const rig = await setup({ mcp: true });
    const result = await rig.send.sendChat({ chatId: "nowhere", text: "a" });
    expect({ result, outbox: rig.store.snapshot().orca.outbox.length }).toEqual({
      result: { ok: false, code: "orca-no-destination" },
      outbox: 0,
    });
  });
});

describe("createOrcaSend.sendTodo", () => {
  it("tm-send-todo: Todo の送信は、ホームチャットへ「Todo: 題」と改行とメモを送り、成功で sentAt が入る", async () => {
    const rig = await setup({ cliOk: true });
    const result = await rig.send.sendTodo({ todoId: "t1" });
    expect(result).toEqual({ ok: true, value: true });
    expect({ sent: rig.sent, sentAt: sentAtOf(rig) }).toEqual({ sent: [["home", "Todo: 牛乳を買う\n低脂肪"]], sentAt: NOW });
    expect(rig.polled).toEqual(["home"]);
  });

  it.each([
    { name: "メモが空なら題だけ", todos: [todo({ memo: "" })], text: "Todo: 牛乳を買う" },
    { name: "送り済みの Todo も送り直せて sentAt が最後に送った時刻になる", todos: [todo({ sentAt: "2026-12-01T00:00:00.000Z" })], text: "Todo: 牛乳を買う\n低脂肪" },
  ])("tm-send-todo: $name", async ({ todos, text }) => {
    const rig = await setup({ cliOk: true, todos });
    const result = await rig.send.sendTodo({ todoId: "t1" });
    expect({ result, sent: rig.sent, sentAt: sentAtOf(rig) }).toEqual({ result: { ok: true, value: true }, sent: [["home", text]], sentAt: NOW });
  });

  it("tm-send-todo: MCP だけが接続中の時は、ホームチャットへ向けて回収キューへ message を積み、成功で sentAt が入る", async () => {
    const rig = await setup({ mcp: true });
    const result = await rig.send.sendTodo({ todoId: "t1" });
    expect(result).toEqual({ ok: true, value: true });
    expect({ sent: rig.sent.length, kinds: outboxKinds(rig), sentAt: sentAtOf(rig) }).toEqual({ sent: 0, kinds: ["message"], sentAt: NOW });
    expect(rig.store.snapshot().orca.messages.map((message) => [message.chatId, message.text])).toEqual([["home", "Todo: 牛乳を買う\n低脂肪"]]);
  });

  it("tm-send-todo-fail: ホームチャットが無ければ orca-no-destination、無い Todo は store-not-found、送信の失敗は orca-send-failed で、どれも sentAt は null のまま", async () => {
    const noHome = await setup({ cliOk: true, chats: [chat("c1", false)] });
    const noTodo = await setup({ cliOk: true });
    const broken = await setup({ cliOk: true, sendFails: true });
    const codes = [
      codeOf(await noHome.send.sendTodo({ todoId: "t1" })),
      codeOf(await noTodo.send.sendTodo({ todoId: "ghost" })),
      codeOf(await broken.send.sendTodo({ todoId: "t1" })),
    ];
    expect({ codes, sentAt: [noHome, noTodo, broken].map(sentAtOf), sent: [noHome, noTodo].map((rig) => rig.sent.length) }).toEqual({
      codes: ["orca-no-destination", "store-not-found", "orca-send-failed"],
      sentAt: [null, null, null],
      sent: [0, 0],
    });
  });

  it("tm-send-todo-fail: CLI も MCP も使えない時は orca-unavailable で、sentAt は null のまま何も送らない", async () => {
    const rig = await setup();
    const result = await rig.send.sendTodo({ todoId: "t1" });
    expect({ result, sentAt: sentAtOf(rig), sent: rig.sent.length }).toEqual({
      result: { ok: false, code: "orca-unavailable" },
      sentAt: null,
      sent: 0,
    });
  });
});

describe("createOrcaSend.answer", () => {
  it("tm-answer-cli: CLI の質問への回答は、item のチャットへ見出し・選択・補足の 3 行を送り、質問を回答済みにして、回収キューへ積まない", async () => {
    const rig = await setup({ cliOk: true });
    const result = await rig.send.answer(answerOf({ freeText: "急ぎ" }));
    expect(result).toEqual({ ok: true, value: true });
    expect({ sent: rig.sent, answered: answeredOf(rig, "cli:7:e1:0"), outbox: rig.store.snapshot().orca.outbox.length }).toEqual({
      sent: [["c1", "item #7 への回答です。\n「どちら?」→ 案 A\n補足: 急ぎ"]],
      answered: true,
      outbox: 0,
    });
    expect(rig.polled).toEqual(["c1"]);
  });

  it.each([
    { name: "選択だけ", patch: { selected: [1] }, text: "item #7 への回答です。\n「どちら?」→ 案 B" },
    { name: "自由入力だけ", patch: { selected: [], freeText: "急ぎ" }, text: "item #7 への回答です。\n補足: 急ぎ" },
    { name: "空文字の自由入力は無いものとして扱う", patch: { freeText: "" }, text: "item #7 への回答です。\n「どちら?」→ 案 A" },
    { name: "複数の選択は label を 、 でつなぐ", patch: { selected: [1, 0] }, text: "item #7 への回答です。\n「どちら?」→ 案 B、案 A", multi: true },
    { name: "質問の text は最後の行だけを引く", patch: {}, text: "item #7 への回答です。\n「どちら?」→ 案 A", questionText: "背景の説明\n\nどちら?" },
    { name: "本文の中の {labels} や $& は置換されずにそのまま入る", patch: { freeText: "{labels} $&" }, text: "item #7 への回答です。\n「どちら?」→ 案 A\n補足: {labels} $&" },
  ])("tm-answer-cli: $name", async ({ patch, text, multi, questionText }) => {
    const rig = await setup({ cliOk: true, questions: [question({ multi: multi === true, text: questionText ?? "どちら?" })] });
    const result = await rig.send.answer(answerOf(patch));
    expect({ result, sent: rig.sent }).toEqual({ result: { ok: true, value: true }, sent: [["c1", text]] });
  });

  it("tm-answer-cli: item の番号が無い CLI の質問は、見出しが「質問への回答です。」になり、ホームチャットへ送る", async () => {
    const rig = await setup({ cliOk: true, questions: [question({ itemNumber: null })] });
    const result = await rig.send.answer(answerOf());
    expect({ result, sent: rig.sent }).toEqual({ result: { ok: true, value: true }, sent: [["home", "質問への回答です。\n「どちら?」→ 案 A"]] });
  });

  it("tm-answer-cli-home: item の chatId が null の CLI の質問への回答はホームチャットへ送る。ホームも無ければ orca-no-destination", async () => {
    const rig = await setup({ cliOk: true, items: [item(null)] });
    const noHome = await setup({ cliOk: true, items: [item(null)], chats: [chat("c1", false)] });
    await rig.send.answer(answerOf());
    const rejected = await noHome.send.answer(answerOf());
    expect([rig.sent[0]?.[0], rejected]).toEqual(["home", { ok: false, code: "orca-no-destination" }]);
    expect({ sent: noHome.sent.length, answered: answeredOf(noHome, "cli:7:e1:0") }).toEqual({ sent: 0, answered: false });
  });

  it.each([
    { name: "item のチャットが保存データの chats に無い", chats: [chat("home", true), chat("c1", false)] },
    { name: "chats が空", chats: [] },
  ])("tm-answer-cli-chat-absent: CLI の質問への回答は、$name でも item の chatId へ 1 回送り、質問を回答済みにする", async ({ chats }) => {
    const rig = await setup({ cliOk: true, chats, items: [item("c-old")] });
    const result = await rig.send.answer(answerOf());
    expect({ result, sent: rig.sent, answered: answeredOf(rig, "cli:7:e1:0"), polled: rig.polled }).toEqual({
      result: { ok: true, value: true },
      sent: [["c-old", "item #7 への回答です。\n「どちら?」→ 案 A"]],
      answered: true,
      polled: ["c-old"],
    });
  });

  it("tm-answer-mcp: MCP の質問への回答は、CLI が成功していても、回収キューへ answer を積んで回答済みにし、CLI を呼ばない", async () => {
    const mcpQuestion = question({ id: "q1", itemNumber: null });
    const rig = await setup({ cliOk: true, mcp: true, questions: [mcpQuestion] });
    const result = await rig.send.answer(answerOf({ questionId: "q1" }));
    expect(result).toEqual({ ok: true, value: true });
    expect({ sent: rig.sent.length, kinds: outboxKinds(rig), answered: answeredOf(rig, "q1"), polled: rig.polled }).toEqual({
      sent: 0,
      kinds: ["answer"],
      answered: true,
      polled: [],
    });
  });

  it("tm-answer-fail: MCP の質問は、無ければ store-not-found、回答済みなら store-conflict、規則に反すれば store-invalid-input で、回収キューへ積まない", async () => {
    const rig = await setup({
      mcp: true,
      questions: [question({ id: "q1", itemNumber: null }), question({ id: "q2", itemNumber: null, answered: true })],
    });
    const codes = [
      codeOf(await rig.send.answer(answerOf({ questionId: "ghost" }))),
      codeOf(await rig.send.answer(answerOf({ questionId: "q2" }))),
      codeOf(await rig.send.answer(answerOf({ questionId: "q1", selected: [9] }))),
    ];
    expect({ codes, outbox: rig.store.snapshot().orca.outbox.length }).toEqual({
      codes: ["store-not-found", "store-conflict", "store-invalid-input"],
      outbox: 0,
    });
  });

  it("tm-answer-fail: CLI の質問への回答は、CLI が成功していなければ orca-unavailable、sendChat の失敗は orca-send-failed で質問は未回答のまま、回答済みは store-conflict、範囲外の添字は store-invalid-input で何も送らない", async () => {
    const offline = await setup({ mcp: true });
    const broken = await setup({ cliOk: true, sendFails: true });
    const done = await setup({ cliOk: true, questions: [question({ answered: true })] });
    const invalid = await setup({ cliOk: true });
    const codes = [
      codeOf(await offline.send.answer(answerOf())),
      codeOf(await broken.send.answer(answerOf())),
      codeOf(await done.send.answer(answerOf())),
      codeOf(await invalid.send.answer(answerOf({ selected: [5] }))),
    ];
    expect({
      codes,
      answered: [offline, broken, invalid].map((rig) => answeredOf(rig, "cli:7:e1:0")),
      sent: [offline, broken, done, invalid].map((rig) => rig.sent.length),
    }).toEqual({
      codes: ["orca-unavailable", "orca-send-failed", "store-conflict", "store-invalid-input"],
      answered: [false, false, false],
      sent: [0, 1, 0, 0],
    });
    expect({ outbox: [offline, broken, done, invalid].map((rig) => rig.store.snapshot().orca.outbox.length), polled: broken.polled }).toEqual({
      outbox: [0, 0, 0, 0],
      polled: [],
    });
  });

  it.each([
    { name: "選択が 2 件で multi が false", patch: { selected: [0, 1] }, multi: false, allowFreeText: true },
    { name: "選択 0 件で自由入力も空", patch: { selected: [], freeText: null }, multi: false, allowFreeText: true },
    { name: "同じ添字を 2 回", patch: { selected: [0, 0] }, multi: true, allowFreeText: true },
    { name: "負の添字", patch: { selected: [-1] }, multi: false, allowFreeText: true },
    { name: "allowFreeText が false なのに自由入力が在る", patch: { freeText: "急ぎ" }, multi: false, allowFreeText: false },
  ])("tm-answer-fail: QUESTION_RULE に反する回答（$name）は store-invalid-input で何も送らない", async ({ patch, multi, allowFreeText }) => {
    const rig = await setup({ cliOk: true, questions: [question({ multi, allowFreeText })] });
    const result = await rig.send.answer(answerOf(patch));
    expect({ result, sent: rig.sent.length, answered: answeredOf(rig, "cli:7:e1:0") }).toEqual({
      result: { ok: false, code: "store-invalid-input" },
      sent: 0,
      answered: false,
    });
  });

  it("tm-answer-fail: 質問が無ければ store-not-found で何も送らない", async () => {
    const rig = await setup({ cliOk: true, questions: [] });
    const result = await rig.send.answer(answerOf());
    expect({ result, sent: rig.sent.length }).toEqual({ result: { ok: false, code: "store-not-found" }, sent: 0 });
  });
});
