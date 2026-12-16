#!/usr/bin/env bun
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Json } from "../../../src/contract/types";

type Envelope = { readonly [key: string]: Json; readonly result: { readonly [key: string]: Json } };

export type FakeTranscript = { readonly state: string; readonly entries: readonly Json[] };

export type FakeState = {
  readonly botList: Envelope;
  readonly botChats: Envelope;
  readonly itemList: Envelope;
  readonly workList: Envelope;
  readonly agentList: Envelope;
  readonly agentRead: Envelope;
  readonly agentSend: Envelope;
  readonly transcripts: { readonly [sessionId: string]: FakeTranscript };
  readonly reply: string;
};

export type FakeCall = {
  readonly argv: readonly string[];
  readonly envKeys: readonly string[];
  readonly env: { readonly [key: string]: string };
};

export type FakeSent = { readonly sessionId: string; readonly text: string };

type Handler = (state: FakeState) => Promise<never>;

const SESSION_PREFIX = "orca_session_id:";
const READ_LIMIT_MAX = 100;
const HANG_MS = 30000;
const HUGE_BYTES = 2000;
const CONTROL_KEYS: readonly string[] = ["FAKE_ORCA_DIR", "FAKE_ORCA_MODE"];
const ECHOED_ENV_SAMPLE = join(import.meta.dirname, "samples", "env.json");
const PLACEHOLDERS = [
  ["--bot=", "--bot=*"],
  ["--text=", "--text=*"],
  [SESSION_PREFIX, `${SESSION_PREFIX}*`],
] as const;

const mode = process.env.FAKE_ORCA_MODE;
const argv = process.argv.slice(2);

const finish = async (code: number, body: string): Promise<never> => {
  await new Promise<void>((resolve) => process.stdout.write(body, () => resolve()));
  return process.exit(code);
};

const succeed = (envelope: Envelope): Promise<never> => finish(0, JSON.stringify(envelope));

const fail = (code: string): Promise<never> => finish(1, JSON.stringify({ ok: false, error: { code, message: code } }));

const append = async (file: string, entry: Json): Promise<void> => {
  const current: readonly Json[] = await readFile(file, "utf8").then(
    (text) => JSON.parse(text),
    () => [],
  );
  await writeFile(file, JSON.stringify([...current, entry]));
};

const tokenOf = (arg: string): string =>
  PLACEHOLDERS.find(([prefix]) => arg.startsWith(prefix))?.[1] ?? (/^\d+$/.test(arg) ? "#" : arg);

const valueAfter = (prefix: string): string => argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) ?? "";

const readSession = async (state: FakeState): Promise<never> => {
  const sessionId = valueAfter(SESSION_PREFIX);
  const transcript = state.transcripts[sessionId];
  const limit = Number(argv[argv.indexOf("--limit") + 1]);
  if (transcript === undefined) return fail("agent_unknown");
  if (limit > READ_LIMIT_MAX) return fail("invalid_argument");
  const entries = transcript.entries.slice(-limit);
  return succeed({
    ...state.agentRead,
    result: {
      ...state.agentRead.result,
      orcaSessionId: sessionId,
      entries,
      limited: entries.length < transcript.entries.length,
      state: transcript.state,
    },
  });
};

const sendToSession = async (state: FakeState, dir: string): Promise<never> => {
  const sessionId = valueAfter(SESSION_PREFIX);
  const text = valueAfter("--text=");
  const transcript = state.transcripts[sessionId];
  if (transcript === undefined) return fail("agent_unknown");
  const next: FakeState = {
    ...state,
    transcripts: {
      ...state.transcripts,
      [sessionId]: {
        state: "done",
        entries: [
          ...transcript.entries,
          { kind: "message", role: "user", text },
          { kind: "message", role: "assistant", text: state.reply },
        ],
      },
    },
  };
  await writeFile(join(dir, "state.json"), JSON.stringify(next));
  await append(join(dir, "sent.json"), { sessionId, text });
  return succeed(state.agentSend);
};

const handlersFor = (dir: string): ReadonlyMap<string, Handler> =>
  new Map<string, Handler>([
    ["bot list --json", (state) => succeed(state.botList)],
    ["bot chats --bot=* --json", (state) => succeed(state.botChats)],
    ["bot item list --bot=* --json", (state) => succeed(state.itemList)],
    ["bot work list --bot=* --json", (state) => succeed(state.workList)],
    ["agent list --json", (state) => succeed(state.agentList)],
    [`agent read ${SESSION_PREFIX}* --limit # --json`, readSession],
    [`agent send ${SESSION_PREFIX}* --text=* --json`, (state) => sendToSession(state, dir)],
  ]);

const behave = async (dir: string): Promise<never> => {
  switch (mode) {
    case "fail":
      return fail("fake_failure");
    case "garbage":
      return finish(0, "not json");
    case "hang":
      await new Promise<void>((resolve) => setTimeout(resolve, HANG_MS));
      return fail("fake_hang_elapsed");
    case "huge":
      return finish(0, JSON.stringify({ ok: true, result: {}, pad: "x".repeat(HUGE_BYTES) }));
    default:
      break;
  }
  const state: FakeState | null = await readFile(join(dir, "state.json"), "utf8").then(
    (text) => JSON.parse(text),
    () => null,
  );
  if (state === null) return fail("fake_state_missing");
  const handler = handlersFor(dir).get(argv.map(tokenOf).join(" "));
  return handler === undefined ? fail("invalid_argument") : handler(state);
};

const echoedEnv = async (): Promise<{ readonly [key: string]: string }> => {
  const keys: readonly string[] = JSON.parse(await readFile(ECHOED_ENV_SAMPLE, "utf8"));
  return Object.fromEntries(
    keys.flatMap((key): [string, string][] => {
      const value = process.env[key];
      return value === undefined ? [] : [[key, value]];
    }),
  );
};

const run = async (): Promise<never> => {
  const dir = process.env.FAKE_ORCA_DIR;
  if (dir === undefined) return fail("fake_dir_missing");
  await append(join(dir, "calls.json"), {
    argv,
    envKeys: Object.keys(process.env)
      .filter((key) => !CONTROL_KEYS.includes(key))
      .toSorted(),
    env: await echoedEnv(),
  });
  return behave(dir);
};

await run();
