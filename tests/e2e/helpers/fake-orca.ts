import { execFile } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Json } from "../../../src/contract/types";
import type { FakeCall, FakeSent, FakeState } from "../../fixtures/orca-cli/fake-orca";

type Envelope = FakeState["botList"];
type Entry = { readonly [key: string]: Json };

export type OrcaOptions = { readonly question: boolean; readonly longHistory?: boolean };

const LONG_HISTORY_PAIRS = 12;

export const LONG_HISTORY_COUNT = 2 * LONG_HISTORY_PAIRS + 2;

export type FakeOrca = {
  readonly binPath: string | null;
  sent(): Promise<readonly { readonly chatId: string; readonly text: string }[]>;
  calls(): Promise<readonly FakeCall[]>;
  dispose(): Promise<void>;
};

export const ORCA_FIXTURE = {
  bot: "e2e-bot",
  homeChat: "00000000-0000-4000-8000-0000000000a1",
  itemChat: "00000000-0000-4000-8000-0000000000a2",
  otherChat: "00000000-0000-4000-8000-0000000000a3",
  homeTitle: "ホーム相談",
  otherTitle: "調査メモ",
  itemNumber: 7,
  itemTitle: "ロゴの案を決める",
  plainItemTitle: "README を整える",
  question: "どちらにしますか？",
  labels: ["案 A", "案 B"],
  earlierUser: "前の依頼です",
  earlierBot: "了解しました",
  reply: "送信を受け取りました",
} as const;

const execFileAsync = promisify(execFile);

const FIXTURES = join(import.meta.dirname, "../../fixtures/orca-cli");
const FAKE_CLI = join(FIXTURES, "fake-orca.ts");
const WARMUP_ARG = "--warmup";
const MINUTE_MS = 60000;
const ITEM_GAP_MS = 1000;

const sample = async (name: string): Promise<Envelope> => JSON.parse(await readFile(join(FIXTURES, "samples", `${name}.json`), "utf8"));

const isEntry = (value: Json | undefined): value is Entry => typeof value === "object" && value !== null && !Array.isArray(value);

const entryOf = (value: Json | undefined): Entry => (isEntry(value) ? value : {});

const listOf = (envelope: Envelope, key: string): readonly Entry[] => {
  const found: Json | undefined = envelope.result[key];
  return Array.isArray(found) ? found.filter(isEntry) : [];
};

const withList = (envelope: Envelope, key: string, entries: readonly Entry[]): Envelope => ({ ...envelope, result: { ...envelope.result, [key]: entries } });

const message = (role: "user" | "assistant", text: string): Json => ({ kind: "message", role, text });

const earlierPairs = (count: number): readonly Json[] =>
  Array.from({ length: count }, (_, index) => index + 1).flatMap((turn) => [
    message("user", `${ORCA_FIXTURE.earlierUser}（${turn}）`),
    message("assistant", `${ORCA_FIXTURE.earlierBot}（${turn}）`),
  ]);

const homeTranscript = (longHistory: boolean): readonly Json[] => [
  ...earlierPairs(longHistory ? LONG_HISTORY_PAIRS : 0),
  message("user", ORCA_FIXTURE.earlierUser),
  message("assistant", ORCA_FIXTURE.earlierBot),
];

const chatEntries = (template: Entry, now: number): readonly Entry[] => [
  { ...template, id: ORCA_FIXTURE.otherChat, title: ORCA_FIXTURE.otherTitle, home: false, lastActivityAt: now, lastSaid: "調べました" },
  { ...template, id: ORCA_FIXTURE.homeChat, title: ORCA_FIXTURE.homeTitle, home: true, lastActivityAt: now - MINUTE_MS, lastSaid: ORCA_FIXTURE.earlierBot },
  { ...template, id: ORCA_FIXTURE.itemChat, title: ORCA_FIXTURE.itemTitle, home: false, lastActivityAt: now - 2 * MINUTE_MS, lastSaid: null },
];

const questionOf = (template: Entry): Json => ({
  ...entryOf(template.question),
  eventId: "e700",
  text: ORCA_FIXTURE.question,
  gist: "",
  decisions: [
    {
      question: ORCA_FIXTURE.question,
      replies: ORCA_FIXTURE.labels.map((label, index) => ({ label, recommended: index === 0 })),
    },
  ],
});

const itemEntries = (needsYou: Entry, waiting: Entry, now: number, withQuestion: boolean): readonly Entry[] => [
  {
    ...needsYou,
    number: ORCA_FIXTURE.itemNumber,
    title: ORCA_FIXTURE.itemTitle,
    status: withQuestion ? "needs_you" : "in_progress",
    chat: { ...entryOf(needsYou.chat), id: ORCA_FIXTURE.itemChat, kind: "chat" },
    question: withQuestion ? questionOf(needsYou) : null,
    updatedAt: now,
  },
  {
    ...waiting,
    number: ORCA_FIXTURE.itemNumber + 1,
    title: ORCA_FIXTURE.plainItemTitle,
    status: "in_progress",
    chat: { ...entryOf(waiting.chat), id: ORCA_FIXTURE.otherChat, kind: "chat" },
    question: null,
    wait: null,
    updatedAt: now - ITEM_GAP_MS,
  },
];

const buildState = async ({ question, longHistory = false }: OrcaOptions): Promise<FakeState> => {
  const now = Date.now();
  const [botList, botChats, itemList, workList, agentList, agentRead, agentSend] = await Promise.all([
    sample("bot-list"),
    sample("bot-chats"),
    sample("item-list"),
    sample("work-list"),
    sample("agent-list"),
    sample("agent-read"),
    sample("agent-send"),
  ]);
  const [botTemplate] = listOf(botList, "bots");
  const [chatTemplate] = listOf(botChats, "chats");
  const [waiting, needsYou] = listOf(itemList, "items");
  return {
    botList: withList(botList, "bots", [{ ...botTemplate, name: ORCA_FIXTURE.bot }]),
    botChats: withList(botChats, "chats", chatEntries(chatTemplate ?? {}, now)),
    itemList: withList(itemList, "items", itemEntries(needsYou ?? {}, waiting ?? {}, now, question)),
    workList,
    agentList,
    agentRead,
    agentSend,
    transcripts: {
      [ORCA_FIXTURE.homeChat]: { state: "done", entries: homeTranscript(longHistory) },
      [ORCA_FIXTURE.itemChat]: { state: "done", entries: [] },
      [ORCA_FIXTURE.otherChat]: { state: "done", entries: [] },
    },
    reply: ORCA_FIXTURE.reply,
  };
};

const launcher = (dir: string): string =>
  [
    "#!/usr/bin/env bun",
    `if (process.argv[2] === ${JSON.stringify(WARMUP_ARG)}) process.exit(0);`,
    `process.env.FAKE_ORCA_DIR = ${JSON.stringify(dir)};`,
    `await import(${JSON.stringify(FAKE_CLI)});`,
    "",
  ].join("\n");

const readList = <T>(path: string): Promise<readonly T[]> =>
  readFile(path, "utf8").then(
    (text) => JSON.parse(text),
    () => [],
  );

const RM_OPTIONS = { recursive: true, force: true, maxRetries: 5, retryDelay: 50 } as const;

export const installFakeOrca = async (options: OrcaOptions): Promise<FakeOrca> => {
  const dir = await mkdtemp(join(tmpdir(), "character-room-e2e-orca-"));
  const binPath = join(dir, "orca");
  await writeFile(binPath, launcher(dir));
  await chmod(binPath, 0o755);
  await execFileAsync(binPath, [WARMUP_ARG], { env: { PATH: process.env.PATH } });
  await writeFile(join(dir, "state.json"), JSON.stringify(await buildState(options)));
  return {
    binPath,
    sent: async () => (await readList<FakeSent>(join(dir, "sent.json"))).map(({ sessionId, text }) => ({ chatId: sessionId, text })),
    calls: () => readList<FakeCall>(join(dir, "calls.json")),
    dispose: () => rm(dir, RM_OPTIONS),
  };
};

export const absentOrca: FakeOrca = {
  binPath: null,
  sent: async () => [],
  calls: async () => [],
  dispose: async () => undefined,
};
