import { execFile } from "node:child_process";
import { chmod, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { onTestFinished } from "vitest";
import type { FakeCall, FakeSent, FakeState } from "../fixtures/orca-cli/fake-orca";

export type { FakeCall, FakeSent, FakeState };

export type FakeOrcaMode = "fail" | "garbage" | "hang" | "huge";

export type FakeOrca = {
  readonly binPath: string;
  calls(): Promise<readonly FakeCall[]>;
  sent(): Promise<readonly FakeSent[]>;
  readState(): Promise<FakeState>;
  writeState(state: FakeState): Promise<void>;
};

type FakeOrcaOptions = { readonly mode?: FakeOrcaMode; readonly state?: FakeState | null };

const execFileAsync = promisify(execFile);

const FIXTURES = join(import.meta.dirname, "../fixtures/orca-cli");
const FAKE_CLI = join(FIXTURES, "fake-orca.ts");

const sample = async (name: string): Promise<FakeState["botList"]> => JSON.parse(await readFile(join(FIXTURES, "samples", `${name}.json`), "utf8"));

export const seedState = async (): Promise<FakeState> => {
  const agentRead = await sample("agent-read");
  const entries = agentRead.result.entries;
  return {
    botList: await sample("bot-list"),
    botChats: await sample("bot-chats"),
    itemList: await sample("item-list"),
    workList: await sample("work-list"),
    agentList: await sample("agent-list"),
    agentRead,
    agentSend: await sample("agent-send"),
    transcripts: { [String(agentRead.result.orcaSessionId)]: { state: String(agentRead.result.state), entries: Array.isArray(entries) ? entries : [] } },
    reply: "reply from fake",
  };
};

const readList = <T>(path: string): Promise<readonly T[]> =>
  readFile(path, "utf8").then(
    (text) => JSON.parse(text),
    () => [],
  );

const WARMUP_ARG = "--warmup";

const launcher = (dir: string, mode: FakeOrcaMode | undefined): string =>
  [
    "#!/usr/bin/env bun",
    `if (process.argv[2] === ${JSON.stringify(WARMUP_ARG)}) process.exit(0);`,
    `process.env.FAKE_ORCA_DIR = ${JSON.stringify(dir)};`,
    ...(mode === undefined ? [] : [`process.env.FAKE_ORCA_MODE = ${JSON.stringify(mode)};`]),
    `await import(${JSON.stringify(FAKE_CLI)});`,
    "",
  ].join("\n");

export const createFakeOrca = async ({ mode, state }: FakeOrcaOptions = {}): Promise<FakeOrca> => {
  const dir = await mkdtemp(join(tmpdir(), "character-room-fake-orca-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const binPath = join(dir, "orca");
  await writeFile(binPath, launcher(dir, mode));
  await chmod(binPath, 0o755);
  await execFileAsync(binPath, [WARMUP_ARG], { env: { PATH: process.env.PATH } });
  const initial = state === undefined ? await seedState() : state;
  if (initial !== null) await writeFile(join(dir, "state.json"), JSON.stringify(initial));
  return {
    binPath,
    calls: () => readList<FakeCall>(join(dir, "calls.json")),
    sent: () => readList<FakeSent>(join(dir, "sent.json")),
    readState: async () => JSON.parse(await readFile(join(dir, "state.json"), "utf8")),
    writeState: async (next) => {
      await writeFile(join(dir, "state.next.json"), JSON.stringify(next));
      await rename(join(dir, "state.next.json"), join(dir, "state.json"));
    },
  };
};
