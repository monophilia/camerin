import { setImmediate as macrotask } from "node:timers/promises";
import { describe, expect, it, onTestFinished } from "vitest";
import { EMPTY_ORCA, EMPTY_STORE, ORCA_CLI, RELAY } from "../../../src/contract/types";
import type {
  Clock,
  OrcaChat,
  OrcaCliAgent,
  OrcaCliBot,
  OrcaCliChat,
  OrcaCliEntry,
  OrcaCliFailure,
  OrcaCliItem,
  OrcaCliPort,
  OrcaCliTranscript,
  OrcaCliWork,
  OrcaItem,
  OrcaMirror,
  OrcaTask,
  PresenceMode,
  Result,
  Scheduler,
  StoreData,
  StoreInternalOp,
} from "../../../src/contract/types";
import { createOrcaCliSync } from "../../../src/main/services/orca-cli-sync";
import { createStoreService } from "../../../src/main/services/store-service";
import { isStoreData } from "../../../src/shared/guards/store";

const AT = Date.parse("2026-12-15T00:00:00.000Z");
const FIRST_SYNC_CALLS = ["listBots", "listChats", "listWork", "listAgents", "listItems", "readChat:home"];

type Reply<T> = Result<T, OrcaCliFailure>;

const ok = <T>(value: T): Reply<T> => ({ ok: true, value });
const fail = (code: OrcaCliFailure = "orca-cli-failed"): Reply<never> => ({ ok: false, code });

type Timer = { readonly id: number; readonly at: number; readonly run: () => void };

const createFakeTime = () => {
  const timers: Timer[] = [];
  const delays: number[] = [];
  const state = { now: 0, lastId: 0 };
  const clock: Clock = { now: () => state.now };
  const scheduler: Scheduler = {
    after: (ms, run) => {
      state.lastId += 1;
      delays.push(ms);
      const timer: Timer = { id: state.lastId, at: state.now + ms, run };
      timers.push(timer);
      return () => {
        const index = timers.indexOf(timer);
        if (index >= 0) timers.splice(index, 1);
      };
    },
  };

  const nextDue = (target: number): Timer | undefined =>
    timers.filter((timer) => timer.at <= target).sort((a, b) => a.at - b.at || a.id - b.id)[0];

  const runDue = async (target: number): Promise<void> => {
    const due = nextDue(target);
    if (due === undefined) return;
    timers.splice(timers.indexOf(due), 1);
    state.now = due.at;
    due.run();
    await macrotask();
    await runDue(target);
  };

  const advance = async (ms: number): Promise<void> => {
    const target = state.now + ms;
    await macrotask();
    await runDue(target);
    state.now = target;
    await macrotask();
  };

  return { clock, scheduler, delays, advance, pending: () => timers.length };
};

const cliChat = (id: string, overrides: Partial<OrcaCliChat> = {}): OrcaCliChat => ({
  id,
  title: id,
  lastActivityAt: AT,
  lastAsked: null,
  lastSaid: null,
  home: false,
  closed: false,
  ...overrides,
});

const cliItem = (overrides: Partial<OrcaCliItem> = {}): OrcaCliItem => ({
  number: 7,
  title: "題",
  description: null,
  doneMeans: null,
  status: "in_progress",
  chatId: "home",
  question: null,
  updatedAt: AT,
  ...overrides,
});

const cliWork = (id: string): OrcaCliWork => ({ id, title: id, agent: null, state: "running", startedAt: AT });

const idsOf = (list: readonly { readonly id: string }[] | null | undefined): readonly string[] | null | undefined =>
  list === null || list === undefined ? list : list.map((entry) => entry.id);

const entry = (role: OrcaCliEntry["role"], text: string): OrcaCliEntry => ({ role, text });

const transcript = (state: string | null, ...entries: readonly OrcaCliEntry[]): Reply<OrcaCliTranscript> => ok({ state, entries });

type World = {
  bots: Reply<readonly OrcaCliBot[]>;
  chats: Reply<readonly OrcaCliChat[]>;
  items: Reply<readonly OrcaCliItem[]>;
  work: Reply<readonly OrcaCliWork[]>;
  agents: Reply<readonly OrcaCliAgent[]>;
  transcripts: Record<string, Reply<OrcaCliTranscript>>;
  hold: Promise<void> | null;
};

const defaultWorld = (): World => ({
  bots: ok([
    { name: "first", paused: false },
    { name: "named", paused: false },
  ]),
  chats: ok([cliChat("home", { home: true }), cliChat("c2"), cliChat("a"), cliChat("b")]),
  items: ok([cliItem()]),
  work: ok([]),
  agents: ok([]),
  transcripts: { home: transcript("done", entry("user", "こんにちは"), entry("assistant", "はい")) },
  hold: null,
});

const createFakeCli = (world: World, clock: Clock) => {
  const calls: string[] = [];
  const itemBots: string[] = [];
  const reads: { readonly chatId: string; readonly at: number }[] = [];
  const flight = { current: 0, max: 0 };

  const run = async <T>(name: string, read: () => T, hold: Promise<void> | null = null): Promise<T> => {
    calls.push(name);
    flight.current += 1;
    flight.max = Math.max(flight.max, flight.current);
    await (hold ?? Promise.resolve());
    const value = read();
    flight.current -= 1;
    return value;
  };

  const port: OrcaCliPort = {
    listBots: () => run("listBots", () => world.bots),
    listChats: () => run("listChats", () => world.chats),
    listItems: (bot) => {
      itemBots.push(bot);
      return run("listItems", () => world.items, world.hold);
    },
    listWork: () => run("listWork", () => world.work),
    listAgents: () => run("listAgents", () => world.agents),
    readChat: (chatId) => {
      reads.push({ chatId, at: clock.now() });
      return run(`readChat:${chatId}`, () => world.transcripts[chatId] ?? fail());
    },
    sendChat: async () => ({ ok: true, value: true }),
  };
  return { port, calls, itemBots, reads, flight };
};

const createStore = async (persisted: StoreData | null, writes: { failing: boolean }) => {
  const service = createStoreService({
    read: async () => ({ ok: true, value: persisted }),
    write: async () => (writes.failing ? { ok: false, code: "store-io" } : { ok: true, value: true }),
    validate: isStoreData,
    clock: { now: () => AT },
    newId: () => "id",
  });
  await service.load();
  return service;
};

const seededItem: OrcaItem = {
  number: 1,
  title: "既存",
  description: "",
  doneMeans: "",
  status: "in-progress",
  chatId: null,
  updatedAt: "2026-12-15T00:00:00.000Z",
};

const SEEDED: StoreData = { ...EMPTY_STORE, orca: { ...EMPTY_ORCA, items: [seededItem] } };

const seededTask: OrcaTask = {
  id: "t-old",
  title: "前のタスク",
  state: "running",
  itemNumber: null,
  agent: null,
  updatedAt: "2026-12-15T00:00:00.000Z",
};

const seededChat: OrcaChat = {
  id: "home",
  title: "前のホーム",
  state: "idle",
  isHome: true,
  summary: null,
  lastActivityAt: "2026-12-15T00:00:00.000Z",
};

const SEEDED_SLOW: StoreData = { ...EMPTY_STORE, orca: { ...EMPTY_ORCA, tasks: [seededTask], chats: [seededChat] } };

type Options = {
  readonly mode?: PresenceMode;
  readonly botName?: string;
  readonly persisted?: StoreData | null;
  readonly world?: Partial<World>;
};

const setup = async (options: Options = {}) => {
  const time = createFakeTime();
  const world: World = { ...defaultWorld(), ...options.world };
  const cli = createFakeCli(world, time.clock);
  const writes = { failing: false };
  const store = await createStore(options.persisted ?? null, writes);
  const link = {
    cliOk: false,
    calls: [] as boolean[],
    events: [] as string[],
    setCliOk: (next: boolean) => {
      link.cliOk = next;
      link.calls.push(next);
      link.events.push(`cli:${next}`);
    },
  };
  const announce = {
    calls: [] as string[],
    questionAsked: (questionId: string) => announce.calls.push(`question-asked:${questionId}`),
    needsYou: (question: { readonly id: string }) => announce.calls.push(`needs-you:${question.id}`),
    chatReplied: (chatId: string) => announce.calls.push(`chat-replied:${chatId}`),
  };
  const presence: { current: PresenceMode } = { current: options.mode ?? "manual" };
  const watched: { current: readonly string[] } = { current: [] };
  const botName = { current: options.botName ?? "" };
  const mirrors: OrcaMirror[] = [];
  const mirrorSpy = {
    snapshot: () => store.snapshot(),
    internal: (op: StoreInternalOp) => {
      if (op.op === "orca.mirror") mirrors.push(op.mirror);
      return store.internal(op);
    },
  };
  const sync = createOrcaCliSync({
    cli: cli.port,
    store: mirrorSpy,
    link,
    announce,
    clock: time.clock,
    scheduler: time.scheduler,
    linkChanged: () => {
      link.events.push("changed");
    },
    mode: () => presence.current,
    watchedChats: () => watched.current,
    settings: () => ({ appPath: "/Applications/Orca.app", botName: botName.current }),
  });
  onTestFinished(() => {
    sync.stop();
  });
  return { time, world, cli, store, writes, link, announce, presence, watched, botName, mirrors, sync, settle: () => macrotask() };
};

const callsDuring = async (rig: Awaited<ReturnType<typeof setup>>, run: () => Promise<unknown>): Promise<readonly string[]> => {
  const before = rig.cli.calls.length;
  await run();
  return rig.cli.calls.slice(before);
};

describe("createOrcaCliSync", () => {
  it("tm-sync-first: 初回の同期は、bots・chats・work・agents・items・ホームの会話を読み、写しを反映して CLI の接続を成功にする", async () => {
    const rig = await setup();
    rig.sync.start();
    await rig.settle();
    expect({ calls: rig.cli.calls, ok: rig.link.cliOk }).toEqual({ calls: FIRST_SYNC_CALLS, ok: true });
    expect({
      items: rig.store.snapshot().orca.items.map((item) => item.number),
      chats: rig.store.snapshot().orca.chats.map((chat) => chat.id),
      homeMessages: rig.store.snapshot().orca.messages.map((message) => [message.chatId, message.role, message.text]),
      events: rig.link.events,
    }).toEqual({
      items: [7],
      chats: ["home", "c2", "a", "b"],
      homeMessages: [
        ["home", "user", "こんにちは"],
        ["home", "bot", "はい"],
      ],
      events: ["cli:true", "changed"],
    });
  });

  it("tm-sync-slow-every: 2〜4 回目の同期は items と会話だけを読み、5 回目にまた遅い読みをする", async () => {
    const rig = await setup();
    const listChatsAt: number[] = [];
    for (const nth of [1, 2, 3, 4, 5]) {
      const calls = await callsDuring(rig, () => rig.sync.syncOnce());
      if (calls.includes("listChats")) listChatsAt.push(nth);
      if (nth === 2) expect(calls).toEqual(["listItems", "readChat:home"]);
    }
    expect(listChatsAt).toEqual([1, 5]);
  });

  it("tm-sync-slow-every: 遅い読みの一部が失敗しても同期が成功した回は、その回を遅い読みの 1 回として数え、5 回目にまた遅い読みをする", async () => {
    const rig = await setup({ world: { work: fail("orca-cli-bad-output") } });
    const listChatsAt: number[] = [];
    for (const nth of [1, 2, 3, 4, 5]) {
      const calls = await callsDuring(rig, () => rig.sync.syncOnce());
      if (calls.includes("listChats")) listChatsAt.push(nth);
    }
    expect({ listChatsAt, ok: rig.link.cliOk }).toEqual({ listChatsAt: [1, 5], ok: true });
  });

  it("tm-sync-interval: 次の同期は、在席が hidden でなければ 15 秒後、hidden なら 60 秒後。hidden の間は会話を読まない。hidden から戻ると、予約を待たずに 1 回同期する", async () => {
    const rig = await setup({ mode: "manual" });
    rig.sync.start();
    await rig.settle();
    rig.presence.current = "hidden";
    rig.sync.presenceChanged();
    await rig.settle();
    const syncsBeforeHidden = rig.cli.calls.filter((call) => call === "listItems").length;
    const readsBeforeHidden = rig.cli.reads.length;
    await rig.time.advance(ORCA_CLI.visibleIntervalMs);
    const delays = [...rig.time.delays];
    const readsWhileHidden = rig.cli.reads.length - readsBeforeHidden;
    const syncsAtHidden = rig.cli.calls.filter((call) => call === "listItems").length - syncsBeforeHidden;

    rig.presence.current = "manual";
    const syncsBeforeReturn = rig.cli.calls.filter((call) => call === "listItems").length;
    rig.sync.presenceChanged();
    await rig.settle();
    const syncsOnReturn = rig.cli.calls.filter((call) => call === "listItems").length - syncsBeforeReturn;

    expect({ delays, readsWhileHidden, syncsOnReturn }).toEqual({ delays: [15000, 60000], readsWhileHidden: 0, syncsOnReturn: 1 });
    expect(syncsAtHidden).toBe(1);
    expect(rig.time.pending()).toBe(1);
  });

  describe("tm-sync-fail", () => {
    const failures: readonly { readonly name: string; readonly code: OrcaCliFailure; readonly world: Partial<World>; readonly botName?: string }[] = [
      { name: "listItems", code: "orca-cli-failed", world: { items: fail("orca-cli-failed") } },
      { name: "listBots", code: "orca-cli-missing", world: { bots: fail("orca-cli-missing") } },
      { name: "対象のボットが一覧に無い", code: "orca-cli-failed", world: {}, botName: "ghost" },
      { name: "listItems", code: "orca-cli-timeout", world: { items: fail("orca-cli-timeout") } },
      { name: "listBots", code: "orca-cli-bad-output", world: { bots: fail("orca-cli-bad-output") } },
      { name: "listItems", code: "orca-cli-too-large", world: { items: fail("orca-cli-too-large") } },
    ];

    it.each(failures)("tm-sync-fail: $name が失敗する同期（$code）は、CLI の接続を失敗にし、保存データを変えない", async ({ world, botName }) => {
      const rig = await setup({ persisted: SEEDED, world, botName: botName ?? "" });
      const before = rig.store.snapshot();
      rig.sync.start();
      await rig.settle();
      expect({ ok: rig.link.cliOk, same: rig.store.snapshot() === before }).toEqual({ ok: false, same: true });
      expect(rig.link.events).toEqual(["cli:false", "changed"]);
    });

    const slowReadFailures: readonly {
      readonly name: string;
      readonly world: Partial<World>;
      readonly mirrored: { readonly tasks: readonly string[] | null; readonly chats: readonly string[] | null };
    }[] = [
      { name: "listWork", world: { work: fail("orca-cli-bad-output") }, mirrored: { tasks: null, chats: ["home", "c2", "a", "b"] } },
      { name: "listChats", world: { chats: fail("orca-cli-timeout") }, mirrored: { tasks: ["w1"], chats: null } },
      { name: "listAgents", world: { agents: fail("orca-cli-too-large") }, mirrored: { tasks: ["w1"], chats: null } },
    ];

    it.each(slowReadFailures)(
      "tm-sync-fail: 遅い読みで $name が失敗した同期は、その写しの欄だけを null にして前のままにし、CLI の接続は成功のまま",
      async ({ world, mirrored }) => {
        const rig = await setup({ persisted: SEEDED_SLOW, world: { work: ok([cliWork("w1")]), ...world } });
        rig.sync.start();
        await rig.settle();
        const [mirror] = rig.mirrors;
        expect({ tasks: idsOf(mirror?.tasks), chats: idsOf(mirror?.chats), ok: rig.link.cliOk }).toEqual({
          tasks: mirrored.tasks,
          chats: mirrored.chats,
          ok: true,
        });
        const stored = rig.store.snapshot().orca;
        expect({ tasks: stored.tasks.map((task) => task.id), chats: stored.chats.map((chat) => chat.id) }).toEqual({
          tasks: mirrored.tasks ?? [seededTask.id],
          chats: mirrored.chats ?? [seededChat.id],
        });
      },
    );

    it("tm-sync-fail: 遅い読みで listChats が失敗した同期でも、ホームの会話は保存データのホームチャットから読む", async () => {
      const rig = await setup({ persisted: SEEDED_SLOW, world: { chats: fail("orca-cli-timeout") } });
      rig.sync.start();
      await rig.settle();
      expect(rig.store.snapshot().orca.messages.map((message) => [message.chatId, message.role])).toEqual([
        ["home", "user"],
        ["home", "bot"],
      ]);
    });

    it("tm-sync-fail: 失敗した同期の後の成功は、遅い読みからやり直す", async () => {
      const rig = await setup({ world: { items: fail("orca-cli-timeout") } });
      await rig.sync.syncOnce();
      rig.world.items = ok([cliItem()]);
      const calls = await callsDuring(rig, () => rig.sync.syncOnce());
      expect({ calls, ok: rig.link.cliOk }).toEqual({ calls: FIRST_SYNC_CALLS, ok: true });
    });

    it("tm-sync-fail: ポートが例外を投げても、CLI の接続は失敗になり、次の同期が予約される", async () => {
      const rig = await setup();
      const failing = createOrcaCliSync({
        cli: {
          ...rig.cli.port,
          listItems: async () => {
            throw new Error("boom");
          },
        },
        store: rig.store,
        link: rig.link,
        announce: rig.announce,
        clock: rig.time.clock,
        scheduler: rig.time.scheduler,
        linkChanged: () => undefined,
        mode: () => "manual",
        watchedChats: () => [],
        settings: () => ({ appPath: "/Applications/Orca.app", botName: "" }),
      });
      onTestFinished(() => {
        failing.stop();
      });
      failing.start();
      await rig.settle();
      expect({ ok: rig.link.cliOk, pending: rig.time.pending() }).toEqual({ ok: false, pending: 1 });
    });
  });

  it("tm-sync-read-fail: readChat だけが失敗した同期は成功で、そのチャットの会話は前のまま", async () => {
    const rig = await setup();
    await rig.sync.syncOnce();
    const before = rig.store.snapshot();
    rig.world.transcripts.home = fail("orca-cli-timeout");
    await rig.sync.syncOnce();
    expect({ ok: rig.link.cliOk, messages: rig.store.snapshot().orca.messages }).toEqual({ ok: true, messages: before.orca.messages });
    expect(before.orca.messages).toHaveLength(2);
  });

  it("tm-sync-bot-name: botName が空なら bot list の先頭、空でなければその名前を --bot に使う", async () => {
    const rig = await setup();
    rig.sync.start();
    await rig.settle();
    rig.botName.current = "named";
    rig.sync.settingsChanged();
    await rig.settle();
    expect({ usedBots: rig.cli.itemBots, slowReadAgain: rig.cli.calls.filter((call) => call === "listBots").length }).toEqual({
      usedBots: ["first", "named"],
      slowReadAgain: 2,
    });
  });

  it("tm-sync-announce: 新しい未回答の CLI の質問が現れた同期で、質問のセリフと注意を 1 回ずつ出し、次の同期で同じ質問が返っても出さない", async () => {
    const question = { eventId: "e2", text: "どうしますか", gist: "", decisions: [] };
    const rig = await setup({ world: { items: ok([cliItem({ status: "needs_you", question })]) } });
    await rig.sync.syncOnce();
    await rig.sync.syncOnce();
    expect(rig.announce.calls).toEqual(["question-asked:cli:7:e2:0", "needs-you:cli:7:e2:0"]);
  });

  it("tm-sync-announce: 回答済みにした CLI の質問が次の同期でも残っていれば、出し直さない", async () => {
    const question = { eventId: "e2", text: "どうしますか", gist: "", decisions: [] };
    const rig = await setup({ world: { items: ok([cliItem({ status: "needs_you", question })]) } });
    await rig.sync.syncOnce();
    await rig.store.internal({ op: "question.mark-answered", questionId: "cli:7:e2:0" });
    await rig.sync.syncOnce();
    expect(rig.announce.calls).toEqual(["question-asked:cli:7:e2:0", "needs-you:cli:7:e2:0"]);
  });

  it("tm-sync-announce: 判断が複数ある質問の item が現れた同期でも、質問のセリフと注意は 1 回ずつ", async () => {
    const decisions = ["一", "二", "三"].map((text) => ({ question: text, replies: [] }));
    const question = { eventId: "e5", text: "確認", gist: "", decisions };
    const rig = await setup({ world: { items: ok([cliItem({ status: "needs_you", question })]) } });
    await rig.sync.syncOnce();
    expect({
      announced: rig.announce.calls,
      stored: rig.store.snapshot().orca.questions.map((stored) => stored.id),
    }).toEqual({
      announced: ["question-asked:cli:7:e5:0", "needs-you:cli:7:e5:0"],
      stored: ["cli:7:e5:0", "cli:7:e5:1", "cli:7:e5:2"],
    });
  });

  it("tm-sync-announce: 質問を持つ item が 2 つ同時に現れた同期では、質問のセリフは 1 回、注意は item ごとに 1 回", async () => {
    const twoDecisions = (eventId: string) => ({ eventId, text: "確認", gist: "", decisions: [{ question: "一", replies: [] }, { question: "二", replies: [] }] });
    const rig = await setup({
      world: {
        items: ok([
          cliItem({ number: 7, status: "needs_you", question: twoDecisions("e7"), updatedAt: AT + 1 }),
          cliItem({ number: 8, status: "needs_you", question: twoDecisions("e8") }),
        ]),
      },
    });
    await rig.sync.syncOnce();
    expect(rig.announce.calls).toEqual(["question-asked:cli:7:e7:0", "needs-you:cli:7:e7:0", "needs-you:cli:8:e8:0"]);
  });

  it("tm-sync-chat-replied: 会話の末尾が bot の新しいメッセージに変わった同期で、返事のセリフを出す。会話が初めて入った同期では出さない", async () => {
    const rig = await setup();
    await rig.sync.syncOnce();
    expect(rig.announce.calls).toEqual([]);
    rig.world.transcripts.home = transcript("done", entry("user", "こんにちは"), entry("assistant", "はい"), entry("assistant", "続きです"));
    await rig.sync.syncOnce();
    expect(rig.announce.calls).toEqual(["chat-replied:home"]);
  });

  it("tm-sync-chat-replied: 末尾が user の会話や、前と同じ会話では出さない", async () => {
    const rig = await setup();
    await rig.sync.syncOnce();
    rig.world.transcripts.home = transcript("working", entry("user", "こんにちは"), entry("assistant", "はい"), entry("user", "もう一つ"));
    await rig.sync.syncOnce();
    await rig.sync.syncOnce();
    expect(rig.announce.calls).toEqual([]);
  });

  it("tm-sync-chat-replied: 読み取りの窓から古いメッセージが押し出されて件数が減っても、末尾が同じ bot の発言なら出さない", async () => {
    const rig = await setup({
      world: { transcripts: { home: transcript("done", entry("user", "一"), entry("assistant", "答え一"), entry("user", "二"), entry("assistant", "答え二")) } },
    });
    await rig.sync.syncOnce();
    rig.world.transcripts.home = transcript("done", entry("assistant", "答え一"), entry("user", "二"), entry("assistant", "答え二"));
    await rig.sync.syncOnce();
    rig.world.transcripts.home = transcript("done", entry("user", "二"), entry("assistant", "答え二"));
    await rig.sync.syncOnce();
    expect(rig.announce.calls).toEqual([]);
  });

  it("tm-sync-chat-replied: state が working の間は本文が伸びても出さず、working でなくなった同期で 1 回だけ出す", async () => {
    const rig = await setup();
    await rig.sync.syncOnce();
    const head = [entry("user", "こんにちは"), entry("assistant", "はい"), entry("user", "調べて")];
    const announcedAfter: (readonly string[])[] = [];
    for (const [state, text] of [
      ["working", "途中"],
      ["working", "途中の続き"],
      ["done", "途中の続きと結論"],
      ["done", "途中の続きと結論"],
    ] as const) {
      rig.world.transcripts.home = transcript(state, ...head, entry("assistant", text));
      await rig.sync.syncOnce();
      announcedAfter.push([...rig.announce.calls]);
    }
    expect(announcedAfter).toEqual([[], [], ["chat-replied:home"], ["chat-replied:home"]]);
  });

  it("tm-sync-chat-replied: working の間に届いた返事が、本文を変えずに working でなくなった同期で 1 回だけ出す", async () => {
    const rig = await setup();
    await rig.sync.syncOnce();
    const replied = [entry("user", "こんにちは"), entry("assistant", "はい"), entry("user", "調べて"), entry("assistant", "結論")];
    rig.world.transcripts.home = transcript("working", ...replied);
    await rig.sync.syncOnce();
    const whileWorking = [...rig.announce.calls];
    rig.world.transcripts.home = transcript("done", ...replied);
    await rig.sync.syncOnce();
    await rig.sync.syncOnce();
    expect({ whileWorking, after: rig.announce.calls }).toEqual({ whileWorking: [], after: ["chat-replied:home"] });
  });

  it("tm-sync-chat-replied: 同じ本文の返事でも、メッセージが増えていれば出す", async () => {
    const rig = await setup();
    await rig.sync.syncOnce();
    rig.world.transcripts.home = transcript("done", entry("user", "こんにちは"), entry("assistant", "はい"), entry("user", "もう一度"), entry("assistant", "はい"));
    await rig.sync.syncOnce();
    expect(rig.announce.calls).toEqual(["chat-replied:home"]);
  });

  it("tm-sync-chat-replied: 読み取りの窓が道具の記録で埋まり会話が空になった後に届いた返事は出す", async () => {
    const rig = await setup();
    await rig.sync.syncOnce();
    rig.world.transcripts.home = transcript("working");
    await rig.sync.syncOnce();
    rig.world.transcripts.home = transcript("done", entry("assistant", "終わりました"));
    await rig.sync.syncOnce();
    expect(rig.announce.calls).toEqual(["chat-replied:home"]);
  });

  describe("tm-sync-reply-poll", () => {
    const pollRig = async () => {
      const rig = await setup();
      rig.sync.start();
      await rig.settle();
      rig.world.transcripts.a = transcript("working", entry("user", "質問"));
      rig.world.transcripts.b = transcript("working", entry("user", "質問"));
      return rig;
    };

    it("tm-sync-reply-poll: 送信の後は 3 秒ごとにそのチャットを読み直し、state が done で末尾が bot になったらやめる。返事が来なければ 180 秒でやめる", async () => {
      const rig = await pollRig();
      const sentAt = rig.time.clock.now();
      rig.sync.notifySent("a");
      rig.sync.notifySent("b");
      await rig.time.advance(ORCA_CLI.replyPollMs);
      rig.world.transcripts.a = transcript("done", entry("user", "質問"), entry("assistant", "答え"));
      await rig.time.advance(ORCA_CLI.replyPollMaxMs + ORCA_CLI.replyPollMs * 10);
      const readsOf = (chatId: string) => rig.cli.reads.filter((read) => read.chatId === chatId);
      const pollsA = readsOf("a").length;
      const lastPollAtB = Math.max(...readsOf("b").map((read) => read.at - sentAt));
      expect({ stoppedOnReply: pollsA, stoppedOnCap: lastPollAtB }).toEqual({ stoppedOnReply: 2, stoppedOnCap: 180000 });
      expect(readsOf("b").map((read) => read.at - sentAt).slice(0, 3)).toEqual([3000, 6000, 9000]);
    });

    it("tm-sync-reply-poll: state が working の間は、末尾が bot でも読み直しを続け、state が done になった読み直しでやめる", async () => {
      const rig = await pollRig();
      const pollsOfA = () => rig.cli.reads.filter((read) => read.chatId === "a").length;
      rig.sync.notifySent("a");
      rig.world.transcripts.a = transcript("working", entry("user", "質問"), entry("assistant", "途中"));
      await rig.time.advance(ORCA_CLI.replyPollMs);
      const pollsWhileWorking = pollsOfA();
      rig.world.transcripts.a = transcript("done", entry("user", "質問"), entry("assistant", "途中"), entry("assistant", "最後"));
      await rig.time.advance(ORCA_CLI.replyPollMs);
      await rig.time.advance(ORCA_CLI.replyPollMaxMs);
      expect({
        pollsWhileWorking,
        pollsTotal: pollsOfA(),
        texts: rig.store.snapshot().orca.messages.filter((message) => message.chatId === "a").map((message) => message.text),
      }).toEqual({ pollsWhileWorking: 1, pollsTotal: 2, texts: ["質問", "途中", "最後"] });
    });

    it("tm-sync-reply-poll: 読み直しで届いた返事は返事のセリフを 1 回だけ出し、次の同期が同じ会話を読んでも重ねない", async () => {
      const rig = await pollRig();
      rig.sync.notifySent("a");
      await rig.time.advance(ORCA_CLI.replyPollMs);
      rig.world.transcripts.a = transcript("done", entry("user", "質問"), entry("assistant", "答え"));
      await rig.time.advance(ORCA_CLI.replyPollMs);
      rig.watched.current = ["a"];
      await rig.sync.syncOnce();
      expect({ announced: rig.announce.calls, messages: rig.store.snapshot().orca.messages.filter((message) => message.chatId === "a").map((message) => message.role) }).toEqual({
        announced: ["chat-replied:a"],
        messages: ["user", "bot"],
      });
    });

    it("tm-sync-reply-poll: 読み直しの失敗は同期の失敗にならず、次の読み直しが続く", async () => {
      const rig = await pollRig();
      rig.world.transcripts.a = fail("orca-cli-timeout");
      const okBefore = rig.link.calls.length;
      rig.sync.notifySent("a");
      await rig.time.advance(ORCA_CLI.replyPollMs * 2);
      expect({ polls: rig.cli.reads.filter((read) => read.chatId === "a").length, linkTouched: rig.link.calls.length - okBefore }).toEqual({ polls: 2, linkTouched: 0 });
    });

    it("tm-sync-reply-poll: 在席が hidden の間は読み直さず、戻ると続ける", async () => {
      const rig = await pollRig();
      const pollsOfA = () => rig.cli.reads.filter((read) => read.chatId === "a").length;
      rig.sync.notifySent("a");
      rig.presence.current = "hidden";
      rig.sync.presenceChanged();
      const readsBefore = rig.cli.reads.length;
      await rig.time.advance(ORCA_CLI.replyPollMs * 3);
      const readsWhileHidden = rig.cli.reads.length - readsBefore;
      rig.presence.current = "manual";
      rig.sync.presenceChanged();
      await rig.time.advance(ORCA_CLI.replyPollMs);
      expect({ readsWhileHidden, pollsOfAAfterReturn: pollsOfA() }).toEqual({ readsWhileHidden: 0, pollsOfAAfterReturn: 1 });
    });

    it("tm-sync-reply-poll: 同じチャットへ送り直すと、読み直しは送り直した時から数え直す", async () => {
      const rig = await pollRig();
      rig.sync.notifySent("b");
      await rig.time.advance(ORCA_CLI.replyPollMaxMs - ORCA_CLI.replyPollMs);
      const resentAt = rig.time.clock.now();
      rig.sync.notifySent("b");
      await rig.time.advance(ORCA_CLI.replyPollMaxMs + ORCA_CLI.replyPollMs * 10);
      const last = Math.max(...rig.cli.reads.filter((read) => read.chatId === "b").map((read) => read.at - resentAt));
      expect(last).toBe(ORCA_CLI.replyPollMaxMs);
    });
  });

  it("tm-sync-watch: 1 回の同期で、ホームと、開いている接続が見ているチャットの和集合を読む。和集合が空になるとホームだけに戻る", async () => {
    const rig = await setup();
    rig.world.transcripts.c2 = transcript("done", entry("user", "別の話"));
    rig.world.transcripts.a = transcript("done", entry("user", "a の話"));
    const readsOf = (calls: readonly string[]) => calls.filter((call) => call.startsWith("readChat:")).map((call) => call.slice("readChat:".length));
    const first = readsOf(await callsDuring(rig, () => rig.sync.syncOnce()));
    rig.watched.current = ["c2", "a"];
    const second = readsOf(await callsDuring(rig, () => rig.sync.syncOnce()));
    rig.watched.current = [];
    const third = readsOf(await callsDuring(rig, () => rig.sync.syncOnce()));
    const readsPerSync = [first, second, third];
    expect(readsPerSync).toEqual([["home"], ["home", "c2", "a"], ["home"]]);
    expect(["c2", "a"].map((chatId) => rig.store.snapshot().orca.messages.some((message) => message.chatId === chatId))).toEqual([true, true]);
  });

  it("tm-sync-watch: ホームを見ている接続があっても、ホームの会話は 1 回だけ読む", async () => {
    const rig = await setup();
    rig.watched.current = ["home", "c2"];
    await rig.sync.syncOnce();
    expect(rig.cli.reads.map((read) => read.chatId)).toEqual(["home", "c2"]);
  });

  it("tm-sync-watch: 接続の上限（RELAY.maxClients）の数の接続が別々のチャットを見ると、ホームと合わせてその数 + 1 のチャットを読む", async () => {
    const watched = Array.from({ length: RELAY.maxClients }, (_, index) => `w${index}`);
    const rig = await setup();
    rig.watched.current = watched;
    await rig.sync.syncOnce();
    expect(rig.cli.reads.map((read) => read.chatId)).toEqual(["home", ...watched]);
  });

  it("tm-sync-serial: 前の同期が終わる前に次の時刻が来ても、同期は重ならない", async () => {
    const release: { current: () => void } = { current: () => undefined };
    const hold = new Promise<void>((resolve) => {
      release.current = resolve;
    });
    const rig = await setup({ mode: "hidden", world: { hold } });
    rig.sync.start();
    await rig.settle();
    await rig.time.advance(ORCA_CLI.visibleIntervalMs * 3);
    rig.presence.current = "manual";
    rig.sync.presenceChanged();
    rig.sync.settingsChanged();
    rig.sync.settingsChanged();
    await rig.settle();
    expect(rig.cli.calls.filter((call) => call === "listItems")).toHaveLength(1);
    release.current();
    await rig.settle();
    expect(rig.cli.flight.max).toBe(1);
    expect(rig.cli.calls.filter((call) => call === "listItems")).toHaveLength(2);
  });

  it("tm-sync-mirror-failed: orca.mirror が失敗コードを返した回は同期の失敗で、CLI の接続を失敗にする", async () => {
    const rig = await setup();
    rig.writes.failing = true;
    await rig.sync.syncOnce();
    expect(rig.link.calls.at(-1)).toBe(false);
    expect(rig.store.snapshot().orca.items).toEqual([]);
  });

  it("stop: 止めた後は、予約された同期も送信の後の読み直しも起きない", async () => {
    const rig = await setup();
    rig.sync.start();
    await rig.settle();
    rig.sync.notifySent("a");
    rig.sync.stop();
    const before = rig.cli.calls.length;
    await rig.time.advance(ORCA_CLI.replyPollMaxMs);
    rig.sync.presenceChanged();
    rig.sync.settingsChanged();
    await rig.settle();
    expect({ calls: rig.cli.calls.length - before, pending: rig.time.pending(), ok: await rig.sync.syncOnce() }).toEqual({ calls: 0, pending: 0, ok: false });
  });
});
