import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { IRODORI } from "../../src/contract/types";
import type { EngineHandle, IrodoriLaunch, Result, Scheduler, TtsFailure, TtsSynthesis } from "../../src/contract/types";
import { createIrodoriWorker } from "../../src/main/adapters/irodori-worker";
import type { IrodoriWorker } from "../../src/main/adapters/irodori-worker";
import {
  createSynthesis,
  parseWorkerLine,
  synthesizeLine,
  workerArgs,
} from "../../src/main/services/irodori-protocol";

type Mode = "ok" | "fatal" | "old-protocol" | "garbage" | "exit-mid" | "silent" | "progress" | "oversized";

type StartEntry = {
  readonly event: "start";
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly pid: number;
};
type InEntry = { readonly event: "in"; readonly type: string; readonly id: string };
type EndEntry = { readonly event: "end"; readonly id: string };
type LogEntry = StartEntry | InEntry | EndEntry;

const FAKE_WORKER = join(import.meta.dirname, "../fixtures/irodori/fake-worker.ts");
const REQUEST = { text: "こんにちは", speakerStyleId: IRODORI.styleNone };
const SECRET_NAME = "SECRET_FOR_TEST";
const TIME_SCALE = 100;
const PROGRESS_MS = 50;
const PROGRESS_ROWS = 12;
const WAV_HEADER_BYTES = 44;

const PROTOCOL = { parseWorkerLine, workerArgs, synthesizeLine, createSynthesis };

const scaledScheduler: Scheduler = {
  after: (ms, run) => {
    const timer = setTimeout(run, ms / TIME_SCALE);
    return () => clearTimeout(timer);
  },
};

const makeDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "character-room-irodori-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
};

const until = (condition: () => boolean | Promise<boolean>, timeoutMs = 8000): Promise<boolean> =>
  vi
    .waitFor(
      async () => {
        if (!(await condition())) throw new Error("条件が未達");
      },
      { timeout: timeoutMs, interval: 10 },
    )
    .then(
      () => true,
      () => false,
    );

const readLog = async (path: string): Promise<readonly LogEntry[]> => {
  const text = await readFile(path, "utf8").catch(() => "");
  return text
    .split("\n")
    .filter((line) => line !== "")
    .map((line): LogEntry => JSON.parse(line));
};

const isStart = (entry: LogEntry): entry is StartEntry => entry.event === "start";

const startsOf = async (path: string): Promise<readonly StartEntry[]> => (await readLog(path)).filter(isStart);

const workerOf = (launch: IrodoriLaunch | null): IrodoriWorker =>
  createIrodoriWorker({
    launch: () => launch,
    env: { ...process.env, [SECRET_NAME]: "secret" },
    scheduler: scaledScheduler,
    protocol: PROTOCOL,
  });

type Rig = {
  readonly worker: IrodoriWorker;
  readonly launch: IrodoriLaunch;
  readonly logPath: string;
};

const makeRig = async (mode: Mode, overrides: Partial<IrodoriLaunch> = {}): Promise<Rig> => {
  const dir = await makeDir();
  const logPath = join(dir, "log.jsonl");
  const modelPath = join(dir, "model.gguf");
  const voiceFilePath = join(dir, "room.voice.gguf");
  await writeFile(
    modelPath,
    JSON.stringify({ mode, log: logPath, progressMs: PROGRESS_MS, progressRows: PROGRESS_ROWS }),
  );
  await writeFile(voiceFilePath, "voice");
  const launch: IrodoriLaunch = { executable: FAKE_WORKER, modelPath, voiceFilePath, modelDir: dir, ...overrides };
  return { worker: workerOf(launch), launch, logPath };
};

const start = (worker: IrodoriWorker): Result<EngineHandle, "tts-engine-missing"> => {
  const spawned = worker.spawn();
  if (spawned.ok) onTestFinished(() => spawned.value.stop(0));
  return spawned;
};

const startReady = async (rig: Rig): Promise<void> => {
  start(rig.worker);
  await until(() => rig.worker.health());
};

const codeOf = (result: Result<TtsSynthesis, TtsFailure>): string => (result.ok ? "ok" : result.code);

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe("createIrodoriWorker", { timeout: 60000 }, () => {
  it("ti-worker-synth: ready の後に health が true になり、合成が WAVE を返す", async () => {
    const rig = await makeRig("ok");

    await startReady(rig);
    const healthy = await rig.worker.health();
    const result = await rig.worker.synthesize(REQUEST);

    expect({
      healthy,
      ok: result.ok,
      bytes: result.ok ? result.value.wav.length : 0,
      timeline: result.ok ? result.value.timeline : 0,
    }).toEqual({ healthy: true, ok: true, bytes: 52, timeline: null });
  });

  it("ti-worker-args-env: 引数は worker・モデル・--add-voice で、環境変数は許可した名前だけ", async () => {
    const rig = await makeRig("ok");

    await startReady(rig);
    const [first] = await startsOf(rig.logPath);
    const recorded = { argv: first?.argv, env: first?.env ?? {} };

    expect({
      argv: recorded.argv,
      modelDir: recorded.env.SPEECH_MODEL_DIR,
      noUpdate: recorded.env.SPEECH_NO_UPDATE_CHECK,
      leaked: SECRET_NAME in recorded.env,
    }).toEqual({
      argv: ["worker", rig.launch.modelPath, "--add-voice", `room=${rig.launch.voiceFilePath}`],
      modelDir: rig.launch.modelDir,
      noUpdate: "1",
      leaked: false,
    });
  });

  it("ti-worker-styles: 声のファイルが在れば styleCustom と styleNone、空なら styleNone だけ", async () => {
    const withVoice = await makeRig("ok");
    const withoutVoice = await makeRig("ok", { voiceFilePath: "" });

    expect([await withVoice.worker.listStyleIds(), await withoutVoice.worker.listStyleIds()]).toEqual([
      { ok: true, value: [IRODORI.styleCustom, IRODORI.styleNone] },
      { ok: true, value: [IRODORI.styleNone] },
    ]);
  });

  it("ti-worker-missing: 実行ファイルが無い・モデルが無い・launch が null のどれでも tts-engine-missing", async () => {
    const noExecutable = await makeRig("ok", { executable: join(tmpdir(), "no-such-irodori-worker") });
    const noModel = await makeRig("ok", { modelPath: join(tmpdir(), "no-such-irodori-model.gguf") });

    const codes = [noExecutable.worker, noModel.worker, workerOf(null)].map((worker) => {
      const spawned = start(worker);
      return spawned.ok ? "ok" : spawned.code;
    });

    expect(codes).toEqual(["tts-engine-missing", "tts-engine-missing", "tts-engine-missing"]);
  });

  it("ti-worker-abs-path: 実行ファイルかモデルのパスが絶対パスでなければ、起動せずに tts-engine-missing", async () => {
    const rig = await makeRig("ok");
    const relativeExecutable = relative(process.cwd(), FAKE_WORKER);
    const relativeModel = relative(process.cwd(), rig.launch.modelPath);

    const codes = [
      workerOf({ ...rig.launch, executable: relativeExecutable }),
      workerOf({ ...rig.launch, modelPath: relativeModel }),
    ].map((worker) => {
      const spawned = start(worker);
      return spawned.ok ? "ok" : spawned.code;
    });
    await until(async () => (await startsOf(rig.logPath)).length > 0, 500);

    expect({ codes, spawned: (await startsOf(rig.logPath)).length }).toEqual({
      codes: ["tts-engine-missing", "tts-engine-missing"],
      spawned: 0,
    });
  });

  it("ti-worker-fatal: fatal・protocol 不一致・JSON でない行・合成中の終了は tts-worker-failed で、failed が true になる", async () => {
    const failingModes: readonly Mode[] = ["fatal", "old-protocol", "garbage"];
    const observe = async (mode: Mode) => {
      const rig = await makeRig(mode);
      start(rig.worker);
      await until(() => rig.worker.failed());
      const healthy = await rig.worker.health();
      const failed = rig.worker.failed();
      return { healthy, failed, code: codeOf(await rig.worker.synthesize(REQUEST)) };
    };
    const observed = await Promise.all(failingModes.map(observe));
    const exitMid = await makeRig("exit-mid");
    await startReady(exitMid);
    const midCode = codeOf(await exitMid.worker.synthesize(REQUEST));
    const midFailed = await until(() => exitMid.worker.failed());

    expect({
      healthy: observed.map((entry) => entry.healthy),
      failed: observed.map((entry) => entry.failed),
      codes: [...observed.map((entry) => entry.code), midCode],
    }).toEqual({
      healthy: [false, false, false],
      failed: [true, true, true],
      codes: ["tts-worker-failed", "tts-worker-failed", "tts-worker-failed", "tts-worker-failed"],
    });
    expect(midFailed).toBe(true);
  });

  it("ti-worker-oversized: maxLineBytes を超える行は、JSON として読めてもプロセスを終了させて tts-worker-failed", async () => {
    const rig = await makeRig("oversized");
    await startReady(rig);

    const result = await rig.worker.synthesize(REQUEST);
    const [first] = await startsOf(rig.logPath);
    const exited = await until(() => !isAlive(first?.pid ?? 0));

    expect({ code: codeOf(result), failed: rig.worker.failed(), exited }).toEqual({
      code: "tts-worker-failed",
      failed: true,
      exited: true,
    });
  });

  it("ti-worker-silence:最後の行から無音の上限を過ぎると tts-timeout でプロセスを終了させ、progress が来る間は待つ", async () => {
    const silentRig = await makeRig("silent");
    await startReady(silentRig);
    const silent = await silentRig.worker.synthesize(REQUEST);
    const [silentStart] = await startsOf(silentRig.logPath);
    const pid = silentStart?.pid ?? 0;
    const exited = await until(() => !isAlive(pid));
    const progressRig = await makeRig("progress");
    await startReady(progressRig);

    const progressing = await progressRig.worker.synthesize(REQUEST);

    expect({ silent, exited, withProgress: progressing.ok }).toEqual({
      silent: { ok: false, code: "tts-timeout" },
      exited: true,
      withProgress: true,
    });
    const inputTypes = (await readLog(silentRig.logPath)).flatMap((entry) => (entry.event === "in" ? [entry.type] : []));
    expect(inputTypes).toEqual(["synthesize"]);
  });

  it("ti-worker-serial: 2 件の合成を同時に頼むと 1 件目の end の後に 2 件目の行が書かれ、どちらも自分の id の音声を受け取る", async () => {
    const rig = await makeRig("ok");
    await startReady(rig);

    const results = await Promise.all([rig.worker.synthesize(REQUEST), rig.worker.synthesize(REQUEST)]);
    const recorded = {
      order: (await readLog(rig.logPath)).flatMap((entry) =>
        entry.event === "start" ? [] : [`${entry.event}:${entry.id}`],
      ),
    };

    expect(recorded.order).toEqual(["in:1", "end:1", "in:2", "end:2"]);
    expect(results.map((result) => (result.ok ? [...result.value.wav.subarray(WAV_HEADER_BYTES)] : []))).toEqual([
      Array.from({ length: 8 }, () => 1),
      Array.from({ length: 8 }, () => 2),
    ]);
  });

  it("ti-worker-late-exit: 前の子プロセスの遅れて届く終了は、いまの子プロセスの failed と health を変えない", async () => {
    const rig = await makeRig("ok");
    const first = start(rig.worker);
    await until(() => rig.worker.health());
    const stopping = first.ok ? first.value.stop(1000) : Promise.resolve();
    start(rig.worker);

    await stopping;
    await until(() => rig.worker.health());

    expect({ failed: rig.worker.failed(), healthy: await rig.worker.health() }).toEqual({
      failed: false,
      healthy: true,
    });
  });
});
