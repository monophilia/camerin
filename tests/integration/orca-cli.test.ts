import { describe, expect, it } from "vitest";
import type { OrcaCliFailure, OrcaCliPort, Result } from "../../src/contract/types";
import { createOrcaCli } from "../../src/main/adapters/orca-cli";
import type { OrcaCliLimits } from "../../src/main/adapters/orca-cli";
import { createFakeOrca, seedState } from "../helpers/fake-orca";
import type { FakeOrca, FakeOrcaMode, FakeState } from "../helpers/fake-orca";

const BOT = "name 1";
const HOME_CHAT = "00000000-0000-4000-8000-000000000006";
const NOT_FOUND = "/nonexistent/orca-cli-fixture/orca";
const SMALL_LIMITS: OrcaCliLimits = { commandTimeoutMs: 200, maxStdoutBytes: 1024 };

const ENV: NodeJS.ProcessEnv = {
  HOME: "/home/tester",
  PATH: process.env.PATH,
  LANG: "ja_JP.UTF-8",
  ORCA_TOKEN: "must-not-reach-the-child",
  NODE_OPTIONS: "--max-old-space-size=64",
};

const connect = (fake: FakeOrca, limits?: OrcaCliLimits): OrcaCliPort => createOrcaCli({ binPath: () => fake.binPath, env: ENV }, limits);

const startCli = async (options: { readonly mode?: FakeOrcaMode; readonly state?: FakeState | null } = {}, limits?: OrcaCliLimits): Promise<OrcaCliPort> =>
  connect(await createFakeOrca(options), limits);

const readOut = <T>(result: Result<T, OrcaCliFailure>): T | Result<never, OrcaCliFailure> => (result.ok ? result.value : result);

const codeOf = (result: Result<unknown, OrcaCliFailure>): string => (result.ok ? "ok" : result.code);

const withChat = async (sessionId: string): Promise<FakeState> => {
  const seed = await seedState();
  return { ...seed, transcripts: { ...seed.transcripts, [sessionId]: { state: "done", entries: [] } } };
};

const withToolEntry = async (): Promise<FakeState> => {
  const seed = await seedState();
  const entries = seed.transcripts[HOME_CHAT]?.entries ?? [];
  return { ...seed, transcripts: { [HOME_CHAT]: { state: "done", entries: [...entries, { kind: "tool", name: "Read", state: "done" }] } } };
};

const withChatsRow = async (row: Readonly<Record<string, string | number | boolean | null>>): Promise<FakeState> => {
  const seed = await seedState();
  return { ...seed, botChats: { ...seed.botChats, result: { ...seed.botChats.result, chats: [row] } } };
};

const withTranscript = async (entries: FakeState["transcripts"][string]["entries"]): Promise<FakeState> => {
  const seed = await seedState();
  return { ...seed, transcripts: { c1: { state: "done", entries } } };
};

describe("createOrcaCli", () => {
  it("ti-cli-reads: 偽の CLI の応答から bots・chats・items・work・agents・会話を、使う欄だけの型で読む", async () => {
    const cli = await startCli({ state: await withToolEntry() });

    const bots = await cli.listBots();
    const chats = await cli.listChats(BOT);
    const items = await cli.listItems(BOT);
    const work = await cli.listWork(BOT);
    const agents = await cli.listAgents();
    const transcript = await cli.readChat(HOME_CHAT, 100);

    expect(readOut(bots)).toEqual([{ name: "name 1", paused: false }]);
    expect(chats.ok ? chats.value[0] : chats).toEqual({
      id: "00000000-0000-4000-8000-000000000005",
      title: "title 5",
      lastActivityAt: 1797327900576,
      lastAsked: "lastAsked 6",
      lastSaid: "lastSaid 7",
      home: false,
      closed: false,
    });
    expect(chats.ok ? chats.value.map(({ id, home }) => [id, home]) : chats).toEqual([
      ["00000000-0000-4000-8000-000000000005", false],
      [HOME_CHAT, true],
      ["00000000-0000-4000-8000-000000000007", false],
    ]);
    expect(readOut(items)).toEqual([
      {
        number: 64,
        title: "title 17",
        description: "description 18",
        doneMeans: "doneMeans 19",
        status: "waiting",
        chatId: "00000000-0000-4000-8000-000000000005",
        question: null,
        updatedAt: 1797327786212,
      },
      {
        number: 32,
        title: "title 24",
        description: null,
        doneMeans: "doneMeans 25",
        status: "needs_you",
        chatId: HOME_CHAT,
        question: {
          eventId: "e600",
          text: "text 27",
          gist: "gist 28",
          decisions: [
            {
              question: "question 29",
              replies: [
                { label: "label 30", recommended: false },
                { label: "label 31", recommended: false },
              ],
            },
            {
              question: "question 32",
              replies: [
                { label: "label 33", recommended: true },
                { label: "label 34", recommended: false },
                { label: "label 35", recommended: false },
              ],
            },
            {
              question: "question 36",
              replies: [
                { label: "label 37", recommended: false },
                { label: "label 38", recommended: false },
                { label: "label 39", recommended: false },
              ],
            },
          ],
        },
        updatedAt: 1796463814185,
      },
      {
        number: 26,
        title: "title 42",
        description: null,
        doneMeans: "doneMeans 43",
        status: "needs_you",
        chatId: HOME_CHAT,
        question: { eventId: "e547", text: "text 45", gist: "gist 46", decisions: [] },
        updatedAt: 1796410569917,
      },
    ]);
    expect(readOut(work)).toEqual([
      { id: "00000000-0000-4000-8000-000000000013", title: "title 47", agent: "agent 48", state: "completed", startedAt: 1797291388000 },
      { id: "00000000-0000-4000-8000-000000000014", title: "title 52", agent: "agent 53", state: "completed", startedAt: 1797275407000 },
      { id: "00000000-0000-4000-8000-000000000015", title: "title 56", agent: "agent 57", state: "completed", startedAt: 1797246116000 },
    ]);
    expect(readOut(agents)).toEqual([
      { orcaSessionId: "00000000-0000-4000-8000-000000000017", kind: "terminal", state: "done" },
      { orcaSessionId: "orcaSessionId 71", kind: "terminal", state: "done" },
      { orcaSessionId: "00000000-0000-4000-8000-000000000018", kind: "terminal", state: "done" },
    ]);
    expect(readOut(transcript)).toEqual({
      state: "done",
      entries: [
        { role: "assistant", text: "text 89" },
        { role: "user", text: "text 90" },
        { role: "assistant", text: "text 91" },
      ],
    });
  });

  it("ti-cli-args: 読み取りの引数は ORCA_CLI_COMMANDS の並びで渡る", async () => {
    const fake = await createFakeOrca({ state: await withChat("c1") });
    const cli = connect(fake);

    await cli.listBots();
    await cli.listChats(BOT);
    await cli.listItems(BOT);
    await cli.listWork(BOT);
    await cli.listAgents();
    await cli.readChat("c1", 100);

    expect((await fake.calls()).map(({ argv }) => argv)).toEqual([
      ["bot", "list", "--json"],
      ["bot", "chats", "--bot=name 1", "--json"],
      ["bot", "item", "list", "--bot=name 1", "--json"],
      ["bot", "work", "list", "--bot=name 1", "--json"],
      ["agent", "list", "--json"],
      ["agent", "read", "orca_session_id:c1", "--limit", "100", "--json"],
    ]);
  });

  it("ti-cli-args: 本文は --text= に続く 1 つの引数のまま渡り、子プロセスの環境変数は HOME・LANG・PATH だけ", async () => {
    const fake = await createFakeOrca({ state: await withChat("c1") });
    const cli = connect(fake);

    const sent = await cli.sendChat("c1", 'a "b" $(c)');
    const [recorded] = await fake.calls();

    expect(recorded).toEqual({ argv: ["agent", "send", "orca_session_id:c1", '--text=a "b" $(c)', "--json"], envKeys: ["HOME", "LANG", "PATH"], env: {} });
    expect(sent).toEqual({ ok: true, value: true });
    expect(await fake.sent()).toEqual([{ sessionId: "c1", text: 'a "b" $(c)' }]);
  });

  it("ti-orca-env: 親の環境の ORCA_ENVIRONMENT・ORCA_PAIRING_CODE は子プロセスへ値のまま渡り、SECRET_X は渡らない", async () => {
    const fake = await createFakeOrca();
    const cli = createOrcaCli({
      binPath: () => fake.binPath,
      env: { ...ENV, ORCA_ENVIRONMENT: "home-lab", ORCA_PAIRING_CODE: "123456", SECRET_X: "must-not-reach-the-child" },
    });

    await cli.listBots();
    const [recorded] = await fake.calls();
    const env = recorded?.env ?? {};

    expect(env.ORCA_PAIRING_CODE).toBe("123456");
    expect(env).toEqual({ ORCA_ENVIRONMENT: "home-lab", ORCA_PAIRING_CODE: "123456" });
    expect(recorded?.envKeys).toEqual(["HOME", "LANG", "ORCA_ENVIRONMENT", "ORCA_PAIRING_CODE", "PATH"]);
  });

  it("ti-cli-args: 送った本文は会話に user の行として入り、直後の読み取りで返事まで読める", async () => {
    const cli = await startCli({ state: await withChat("c1") });

    await cli.sendChat("c1", "こんにちは");
    const transcript = await cli.readChat("c1", 100);

    expect(transcript.ok ? transcript.value.entries : transcript).toEqual([
      { role: "user", text: "こんにちは" },
      { role: "assistant", text: "reply from fake" },
    ]);
  });

  it("ti-cli-failures: 実行ファイルが無い・exit 1 と {ok:false}・JSON でない出力・型の合わない出力を、コードに分ける", async () => {
    const missing = createOrcaCli({ binPath: () => NOT_FOUND, env: ENV });
    const failed = await startCli({ mode: "fail" });
    const garbage = await startCli({ mode: "garbage" });
    const mistyped = await startCli({ state: await withChatsRow({ id: "c1", title: null, lastActivityAt: "yesterday", lastAsked: null, lastSaid: null, home: false, closed: false }) });

    const codes = [
      codeOf(await missing.listBots()),
      codeOf(await failed.listBots()),
      codeOf(await garbage.listBots()),
      codeOf(await mistyped.listChats(BOT)),
    ];

    expect(codes).toEqual(["orca-cli-missing", "orca-cli-failed", "orca-cli-bad-output", "orca-cli-bad-output"]);
  });

  it.each([
    {
      name: "state.json が無いと exit 1 で orca-cli-failed",
      run: async () => (await startCli({ state: null })).listBots(),
      expected: "orca-cli-failed",
    },
    {
      name: "exit 0 でも ok が true でなければ orca-cli-failed",
      run: async () => {
        const seed = await seedState();
        return (await startCli({ state: { ...seed, botList: { ...seed.botList, ok: false } } })).listBots();
      },
      expected: "orca-cli-failed",
    },
    {
      name: "宛先の無い送信は CLI が exit 1 を返し orca-cli-failed",
      run: async () => (await startCli({ state: await withChat("c1") })).sendChat("nobody", "本文"),
      expected: "orca-cli-failed",
    },
    {
      name: "result.status が accepted でない送信は orca-cli-failed",
      run: async () => {
        const seed = await withChat("c1");
        return (await startCli({ state: { ...seed, agentSend: { ...seed.agentSend, result: { ...seed.agentSend.result, status: "rejected" } } } })).sendChat("c1", "本文");
      },
      expected: "orca-cli-failed",
    },
    {
      name: "NUL を含む本文は子プロセスを起動できず orca-cli-failed",
      run: async () => (await startCli({ state: await withChat("c1") })).sendChat("c1", "a\u0000b"),
      expected: "orca-cli-failed",
    },
    {
      name: "実行ファイルの親がファイルなら orca-cli-missing",
      run: async () => {
        const fake = await createFakeOrca();
        return createOrcaCli({ binPath: () => `${fake.binPath}/orca`, env: ENV }).listBots();
      },
      expected: "orca-cli-missing",
    },
    {
      name: "使う欄が無い応答は orca-cli-bad-output",
      run: async () => {
        const seed = await seedState();
        return (await startCli({ state: { ...seed, agentList: { ...seed.agentList, result: {} } } })).listAgents();
      },
      expected: "orca-cli-bad-output",
    },
    {
      name: "会話の message の text が文字列でなければ orca-cli-bad-output",
      run: async () => (await startCli({ state: await withTranscript([{ kind: "message", role: "user", text: 7 }]) })).readChat("c1", 100),
      expected: "orca-cli-bad-output",
    },
  ])("ti-cli-failures: $name", async ({ run, expected }) => {
    expect(codeOf(await run())).toBe(expected);
  });

  it("ti-cli-limits: タイムアウトを過ぎた CLI は orca-cli-timeout、出力の上限を超えた CLI は orca-cli-too-large", async () => {
    const silent = await startCli({ mode: "hang" }, SMALL_LIMITS);
    const loud = await startCli({ mode: "huge" }, { commandTimeoutMs: 5000, maxStdoutBytes: SMALL_LIMITS.maxStdoutBytes });

    const codes = [codeOf(await silent.listBots()), codeOf(await loud.listBots())];

    expect(codes).toEqual(["orca-cli-timeout", "orca-cli-too-large"]);
  });

  it("ti-cli-limits: 上限以内の応答は小さい上限でも読める", async () => {
    const cli = await startCli({}, { commandTimeoutMs: 5000, maxStdoutBytes: 1024 });

    expect(readOut(await cli.listBots())).toEqual([{ name: "name 1", paused: false }]);
  });

  it("ti-cli-dash-args: -- で始まる本文とボットの名前も、元のまま 1 つの引数で渡る", async () => {
    const texts = ["--now", "--foo", "- item"];
    const fake = await createFakeOrca({ state: await withChat("c1") });
    const cli = connect(fake);

    const results = [await cli.sendChat("c1", "--now"), await cli.sendChat("c1", "--foo"), await cli.sendChat("c1", "- item")];
    await cli.listChats("--x");
    const calls = await fake.calls();
    const recordedTexts = (await fake.sent()).map(({ text }) => text);
    const botArg = calls.at(-1)?.argv.find((arg) => arg.startsWith("--bot="));

    expect(results.map(codeOf)).toEqual(["ok", "ok", "ok"]);
    expect({ texts: recordedTexts, botArg }).toEqual({ texts, botArg: "--bot=--x" });
  });
});
