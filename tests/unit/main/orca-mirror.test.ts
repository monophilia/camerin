import { describe, expect, it } from "vitest";
import { OPEN_ITEM_STATUSES, ORCA_CLI_WORK_STATES, STORE_LIMITS, UI_MESSAGES } from "../../../src/contract/types";
import type { OrcaCliAgent, OrcaCliChat, OrcaCliDecision, OrcaCliEntry, OrcaCliItem, OrcaCliQuestion, OrcaCliWork } from "../../../src/contract/types";
import { buildMirror } from "../../../src/main/services/orca-mirror";
import type { MirrorInput } from "../../../src/main/services/orca-mirror";

const AT = Date.parse("2026-12-15T00:00:00.000Z");
const AT_ISO = "2026-12-15T00:00:00.000Z";
const HOUR = 3600000;

const input = (overrides: Partial<MirrorInput> = {}): MirrorInput => ({ items: [], work: null, chats: null, agents: [], transcripts: [], ...overrides });

const cliItem = (overrides: Partial<OrcaCliItem> = {}): OrcaCliItem => ({
  number: 7,
  title: "t",
  description: null,
  doneMeans: null,
  status: "needs_you",
  chatId: "c1",
  question: null,
  updatedAt: AT,
  ...overrides,
});

const cliQuestion = (overrides: Partial<OrcaCliQuestion> = {}): OrcaCliQuestion => ({ eventId: "e2", text: "本文", gist: "", decisions: [], ...overrides });

const decision = (question: string, labels: readonly string[], recommendedIndex: number | null = null): OrcaCliDecision => ({
  question,
  replies: labels.map((label, index) => ({ label, recommended: index === recommendedIndex })),
});

const cliChat = (overrides: Partial<OrcaCliChat> = {}): OrcaCliChat => ({
  id: "c1",
  title: "t",
  lastActivityAt: AT,
  lastAsked: null,
  lastSaid: null,
  home: false,
  closed: false,
  ...overrides,
});

const cliWork = (overrides: Partial<OrcaCliWork> = {}): OrcaCliWork => ({ id: "w1", title: "作業", agent: "claude", state: "completed", startedAt: AT, ...overrides });

const cliEntry = (role: OrcaCliEntry["role"], text: string): OrcaCliEntry => ({ role, text });

const transcriptOf = (chatId: string, entries: readonly OrcaCliEntry[]): MirrorInput["transcripts"][number] => ({ chatId, transcript: { state: null, entries } });

const range = (count: number): readonly number[] => Array.from({ length: count }, (_, index) => index);

describe("buildMirror", () => {
  describe("item", () => {
    it("tm-mirror-items: status の _ を - に替え、null を空文字に、updatedAt を ISO に写し、閉じた状態の item は入れない", () => {
      const mirror = buildMirror(
        input({
          items: [
            cliItem(),
            cliItem({ number: 8, status: "done" }),
            cliItem({ number: 9, status: "canceled" }),
            cliItem({ number: 10, status: "snoozed" }),
          ],
        }),
      );
      expect(mirror.items).toEqual([{ number: 7, title: "t", description: "", doneMeans: "", status: "needs-you", chatId: "c1", updatedAt: "2026-12-15T00:00:00.000Z" }]);
    });

    it.each(OPEN_ITEM_STATUSES)("tm-mirror-items: 開いた状態 %s を取る", (status) => {
      const mirror = buildMirror(input({ items: [cliItem({ status: status.replaceAll("-", "_") })] }));
      expect(mirror.items.map((item) => item.status)).toEqual([status]);
    });

    it("tm-mirror-items: description・doneMeans は値が在ればそのまま、chatId が null なら null", () => {
      const mirror = buildMirror(input({ items: [cliItem({ description: "説明", doneMeans: "完了条件", chatId: null })] }));
      expect(mirror.items.map((item) => [item.description, item.doneMeans, item.chatId])).toEqual([["説明", "完了条件", null]]);
    });

    it("tm-mirror-items: 新しい順に並べ、同じ時刻は入力の順を保つ", () => {
      const mirror = buildMirror(
        input({
          items: [cliItem({ number: 1, updatedAt: AT }), cliItem({ number: 2, updatedAt: AT + HOUR }), cliItem({ number: 3, updatedAt: AT }), cliItem({ number: 4, updatedAt: AT - HOUR })],
        }),
      );
      expect(mirror.items.map((item) => item.number)).toEqual([2, 1, 3, 4]);
    });

    it("tm-mirror-items: 閉じた状態と未知の状態の item の質問は写しに入れない", () => {
      const question = cliQuestion({ decisions: [decision("どちら?", ["A", "B"])] });
      const mirror = buildMirror(input({ items: [cliItem({ number: 8, status: "done", question }), cliItem({ number: 9, status: "snoozed", question })] }));
      expect(mirror.questions).toEqual([]);
    });

    it("tm-mirror-items: 時刻が日時にならない値の updatedAt は空文字にする", () => {
      const mirror = buildMirror(input({ items: [cliItem({ updatedAt: Number.MAX_VALUE })] }));
      expect(mirror.items.map((item) => item.updatedAt)).toEqual([""]);
    });
  });

  describe("質問", () => {
    it("tm-mirror-question: decisions が 2 件の質問は 2 件に分かれ、id は cli:番号:eventId:添字、先頭にだけ gist が付き、recommended は true の reply の添字", () => {
      const question = cliQuestion({ gist: "要点", decisions: [decision("どちら?", ["A", "B"], 0), decision("次は?", ["はい", "いいえ"])] });
      const mirror = buildMirror(input({ items: [cliItem({ question })] }));
      expect(mirror.questions.map((entry) => [entry.id, entry.text, entry.recommended])).toEqual([
        ["cli:7:e2:0", "要点\n\nどちら?", 0],
        ["cli:7:e2:1", "次は?", null],
      ]);
    });

    it("tm-mirror-question: 質問の欄は item の番号・時刻と選択肢から作り、未回答・自由入力可・複数選択なしにする", () => {
      const question = cliQuestion({ decisions: [decision("どちら?", ["A", "B"], 1)] });
      const mirror = buildMirror(input({ items: [cliItem({ question })] }));
      expect(mirror.questions).toEqual([
        {
          id: "cli:7:e2:0",
          itemNumber: 7,
          text: "どちら?",
          options: [
            { label: "A", detail: null },
            { label: "B", detail: null },
          ],
          recommended: 1,
          multi: false,
          allowFreeText: true,
          askedAt: AT_ISO,
          answered: false,
        },
      ]);
    });

    it("tm-mirror-question: question が null の item は質問を作らず、質問は item の新しい順に並ぶ", () => {
      const older = cliItem({ number: 1, updatedAt: AT, question: cliQuestion({ eventId: "e1", decisions: [decision("古い?", ["A"])] }) });
      const plain = cliItem({ number: 2, updatedAt: AT + HOUR });
      const newer = cliItem({ number: 3, updatedAt: AT + 2 * HOUR, question: cliQuestion({ eventId: "e3", decisions: [decision("新しい?", ["A"])] }) });
      const mirror = buildMirror(input({ items: [older, plain, newer] }));
      expect(mirror.questions.map((entry) => entry.id)).toEqual(["cli:3:e3:0", "cli:1:e1:0"]);
    });

    it("tm-mirror-question-plain: decisions の鍵が無い質問は 1 件で、text は gist（空なら text）、選択肢は 0 件。reply が 9 件の decision は 8 件に切り、9 件目だけが recommended なら null", () => {
      const plainItem = cliItem({ number: 7, question: cliQuestion({ eventId: "e1", text: "本文", gist: "要点" }) });
      const longItem = cliItem({ number: 8, question: cliQuestion({ eventId: "e2", decisions: [decision("多い?", range(9).map((index) => `案${index}`), 8)] }) });
      const mirror = buildMirror(input({ items: [plainItem, longItem] }));
      const plain = mirror.questions.find((entry) => entry.itemNumber === 7);
      const long = mirror.questions.find((entry) => entry.itemNumber === 8);
      expect([plain?.options.length, plain?.text, long?.options.length, long?.recommended]).toEqual([0, "要点", 8, null]);
    });

    it("tm-mirror-question-plain: decisions の鍵が無く gist が空の質問は、id が cli:番号:eventId:0 で text は質問の text", () => {
      const mirror = buildMirror(input({ items: [cliItem({ question: cliQuestion({ eventId: "e5", text: "本文", gist: "" }) })] }));
      expect(mirror.questions.map((entry) => [entry.id, entry.text, entry.recommended])).toEqual([["cli:7:e5:0", "本文", null]]);
    });

    it("tm-mirror-question-plain: gist が空の decisions 付き質問は、先頭の decision の text にも gist を付けない", () => {
      const mirror = buildMirror(input({ items: [cliItem({ question: cliQuestion({ gist: "", decisions: [decision("どちら?", ["A"])] }) })] }));
      expect(mirror.questions.map((entry) => entry.text)).toEqual(["どちら?"]);
    });
  });

  describe("チャット", () => {
    const home = cliChat({ id: "home", title: "Home", home: true, lastActivityAt: AT });
    const untitled = cliChat({ id: "c2", title: null, lastActivityAt: AT + HOUR });
    const closed = cliChat({ id: "c1", closed: true, lastActivityAt: AT + 2 * HOUR });
    const agents: readonly OrcaCliAgent[] = [
      { orcaSessionId: "c2", kind: "chat", state: "working" },
      { orcaSessionId: "home", kind: "terminal", state: "working" },
    ];

    it("tm-mirror-chats: 閉じたものを除き、ホームを先頭に並べ、title の null は無題の文言、working のチャットは active にする", () => {
      const mirror = buildMirror(input({ chats: [closed, untitled, home], agents }));
      expect(mirror.chats?.map((chat) => [chat.id, chat.isHome, chat.title, chat.state])).toEqual([
        ["home", true, "Home", "idle"],
        ["c2", false, "無題のチャット", "active"],
      ]);
    });

    it("tm-mirror-chats: 無題の文言は契約の UI_MESSAGES.chatUntitled にする", () => {
      const mirror = buildMirror(input({ chats: [untitled] }));
      expect(mirror.chats?.map((chat) => chat.title)).toEqual([UI_MESSAGES.chatUntitled]);
    });

    it("tm-mirror-chats: ホーム以外は lastActivityAt の新しい順に並べ、lastActivityAt を ISO にする", () => {
      const older = cliChat({ id: "c3", lastActivityAt: AT - HOUR });
      const newer = cliChat({ id: "c4", lastActivityAt: AT + 3 * HOUR });
      const mirror = buildMirror(input({ chats: [older, home, newer] }));
      expect(mirror.chats?.map((chat) => [chat.id, chat.lastActivityAt])).toEqual([
        ["home", AT_ISO],
        ["c4", "2026-12-15T03:00:00.000Z"],
        ["c3", "2026-12-14T23:00:00.000Z"],
      ]);
    });

    it.each([
      { name: "lastSaid が在れば lastSaid", lastAsked: "問い", lastSaid: "答え", expected: "答え" },
      { name: "lastSaid が null なら lastAsked", lastAsked: "問い", lastSaid: null, expected: "問い" },
      { name: "どちらも null なら null", lastAsked: null, lastSaid: null, expected: null },
    ])("tm-mirror-chats: summary は $name", ({ lastAsked, lastSaid, expected }) => {
      const mirror = buildMirror(input({ chats: [cliChat({ lastAsked, lastSaid })] }));
      expect(mirror.chats?.map((chat) => chat.summary)).toEqual([expected]);
    });

    it.each([
      { name: "kind が chat で state が working なら active", agent: { orcaSessionId: "c1", kind: "chat", state: "working" }, expected: "active" },
      { name: "state が done なら idle", agent: { orcaSessionId: "c1", kind: "chat", state: "done" }, expected: "idle" },
      { name: "kind が terminal なら idle", agent: { orcaSessionId: "c1", kind: "terminal", state: "working" }, expected: "idle" },
      { name: "別のセッションの working は無関係で idle", agent: { orcaSessionId: "c9", kind: "chat", state: "working" }, expected: "idle" },
    ])("tm-mirror-chats: state は $name", ({ agent, expected }) => {
      const mirror = buildMirror(input({ chats: [cliChat()], agents: [agent] }));
      expect(mirror.chats?.map((chat) => chat.state)).toEqual([expected]);
    });

    it("tm-mirror-chats: chats が null なら chats は null で、空の配列なら空の配列", () => {
      expect([buildMirror(input({ chats: null })).chats, buildMirror(input({ chats: [] })).chats]).toEqual([null, []]);
    });
  });

  describe("会話", () => {
    it("tm-mirror-messages: assistant を bot、user を user に写し、id は位置から作り、at は空文字", () => {
      const mirror = buildMirror(input({ transcripts: [transcriptOf("home", [cliEntry("user", "a"), cliEntry("assistant", "b")])] }));
      expect(mirror.transcripts[0]?.messages).toEqual([
        { id: "cli:home:0", chatId: "home", role: "user", text: "a", at: "" },
        { id: "cli:home:1", chatId: "home", role: "bot", text: "b", at: "" },
      ]);
    });

    it("tm-mirror-messages: 会話はチャットごとに分かれ、入力の順に並ぶ", () => {
      const mirror = buildMirror(input({ transcripts: [transcriptOf("c2", [cliEntry("user", "x")]), transcriptOf("home", [cliEntry("assistant", "y")])] }));
      expect(mirror.transcripts.map((transcript) => [transcript.chatId, transcript.messages.map((message) => message.id)])).toEqual([
        ["c2", ["cli:c2:0"]],
        ["home", ["cli:home:0"]],
      ]);
    });

    it("tm-mirror-messages: 会話が空のチャットも、空の会話として写す", () => {
      const mirror = buildMirror(input({ transcripts: [transcriptOf("home", [])] }));
      expect(mirror.transcripts).toEqual([{ chatId: "home", messages: [] }]);
    });
  });

  describe("上限", () => {
    it("tm-mirror-limits: 会話は末尾の 50 件だけを残し、2001 文字の本文は 2000 文字に収める。2 つ目の home は isHome にしない", () => {
      const entries = range(STORE_LIMITS.messagesPerChat + 1).map((index) => cliEntry("user", index === 1 ? "あ".repeat(2001) : `m${index}`));
      const mirror = buildMirror(
        input({
          chats: [cliChat({ id: "home", home: true }), cliChat({ id: "c2", home: true, lastActivityAt: AT + HOUR })],
          transcripts: [transcriptOf("home", entries)],
        }),
      );
      const messages = mirror.transcripts[0]?.messages ?? [];
      const homes = mirror.chats?.filter((chat) => chat.isHome).length;
      expect([messages.length, messages[0]?.text.length, homes]).toEqual([50, 2000, 1]);
    });

    it("tm-mirror-limits: 残した会話の id は、残した中の添字で振る", () => {
      const entries = range(STORE_LIMITS.messagesPerChat + 1).map((index) => cliEntry("user", `m${index}`));
      const mirror = buildMirror(input({ transcripts: [transcriptOf("home", entries)] }));
      const messages = mirror.transcripts[0]?.messages ?? [];
      expect([messages[0]?.id, messages[0]?.text, messages.at(-1)?.id, messages.at(-1)?.text]).toEqual(["cli:home:0", "m1", "cli:home:49", "m50"]);
    });

    it("tm-mirror-limits: 切る位置がサロゲートペアの途中なら、ペアを割らずに 1 つ手前で切る", () => {
      const mirror = buildMirror(input({ transcripts: [transcriptOf("home", [cliEntry("assistant", `${"a".repeat(1999)}😀`)])] }));
      expect(mirror.transcripts[0]?.messages.map((message) => message.text.length)).toEqual([1999]);
    });

    it("tm-mirror-limits: item・タスク・チャットは、それぞれ上限の件数までにする", () => {
      const mirror = buildMirror(
        input({
          items: range(STORE_LIMITS.items + 1).map((index) => cliItem({ number: index })),
          work: range(STORE_LIMITS.tasks + 1).map((index) => cliWork({ id: `w${index}` })),
          chats: range(STORE_LIMITS.chats + 1).map((index) => cliChat({ id: `c${index}` })),
        }),
      );
      expect([mirror.items.length, mirror.tasks?.length, mirror.chats?.length]).toEqual([STORE_LIMITS.items, STORE_LIMITS.tasks, STORE_LIMITS.chats]);
    });

    it("tm-mirror-limits: 件数の上限で切るとき、残すのは新しいものとホームチャット", () => {
      const chats = [cliChat({ id: "old", lastActivityAt: AT - HOUR }), cliChat({ id: "home", home: true, lastActivityAt: AT - 2 * HOUR }), ...range(STORE_LIMITS.chats - 1).map((index) => cliChat({ id: `c${index}`, lastActivityAt: AT + index }))];
      const mirror = buildMirror(input({ chats }));
      const ids = mirror.chats?.map((chat) => chat.id) ?? [];
      expect([ids[0], ids.includes("old")]).toEqual(["home", false]);
    });

    it("tm-mirror-limits: 文字列の欄は、保存データの欄の上限に収める", () => {
      const question = cliQuestion({ eventId: "e2", decisions: [decision("あ".repeat(2001), ["い".repeat(121)])] });
      const mirror = buildMirror(
        input({
          items: [cliItem({ title: "う".repeat(121), description: "え".repeat(2001), doneMeans: "お".repeat(2001), question })],
          work: [cliWork({ title: "か".repeat(121), agent: "き".repeat(41) })],
          chats: [cliChat({ title: "く".repeat(121), lastSaid: "け".repeat(401) })],
        }),
      );
      expect([
        mirror.items.map((item) => [item.title.length, item.description.length, item.doneMeans.length]),
        mirror.questions.map((entry) => [entry.text.length, entry.options.map((option) => option.label.length)]),
        mirror.tasks?.map((task) => [task.title.length, task.agent?.length]),
        mirror.chats?.map((chat) => [chat.title.length, chat.summary?.length]),
      ]).toEqual([[[120, 2000, 2000]], [[2000, [120]]], [[120, 40]], [[120, 400]]]);
    });
  });

  describe("作業", () => {
    it("tm-mirror-work: state が completed なら succeeded、表に無い値なら running に写す", () => {
      const mirror = buildMirror(input({ work: [cliWork({ id: "w1", state: "completed", startedAt: AT + HOUR }), cliWork({ id: "w2", state: "queued", startedAt: AT })] }));
      expect(mirror.tasks?.map((task) => task.state)).toEqual(["succeeded", "running"]);
    });

    it.each(Object.entries(ORCA_CLI_WORK_STATES))("tm-mirror-work: state %s は契約の表のとおり %s に写す", (state, expected) => {
      const mirror = buildMirror(input({ work: [cliWork({ state })] }));
      expect(mirror.tasks?.map((task) => task.state)).toEqual([expected]);
    });

    it.each(["constructor", "toString", "__proto__", ""])("tm-mirror-work: 表の鍵ではない値 %j は running に写す", (state) => {
      const mirror = buildMirror(input({ work: [cliWork({ state })] }));
      expect(mirror.tasks?.map((task) => task.state)).toEqual(["running"]);
    });

    it("tm-mirror-work: id・title・agent を写し、itemNumber は null、updatedAt は startedAt の ISO で、新しい順に並べる", () => {
      const mirror = buildMirror(
        input({ work: [cliWork({ id: "w1", title: "古い", agent: null, startedAt: AT }), cliWork({ id: "w2", title: "新しい", agent: "claude", startedAt: AT + HOUR })] }),
      );
      expect(mirror.tasks).toEqual([
        { id: "w2", title: "新しい", state: "succeeded", itemNumber: null, agent: "claude", updatedAt: "2026-12-15T01:00:00.000Z" },
        { id: "w1", title: "古い", state: "succeeded", itemNumber: null, agent: null, updatedAt: AT_ISO },
      ]);
    });

    it("tm-mirror-work: work が null なら tasks は null で、空の配列なら空の配列", () => {
      expect([buildMirror(input({ work: null })).tasks, buildMirror(input({ work: [] })).tasks]).toEqual([null, []]);
    });
  });
});
