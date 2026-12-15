import { spawn } from "node:child_process";
import type { ChildProcessByStdio } from "node:child_process";
import { statSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { Readable, Writable } from "node:stream";
import { IRODORI, TTS } from "../../contract/types";
import type {
  EngineHandle,
  IrodoriLaunch,
  IrodoriWorkerMessage,
  Result,
  Scheduler,
  TtsEnginePort,
  TtsFailure,
  TtsSynthesis,
} from "../../contract/types";

export type IrodoriSynthesis =
  | { readonly state: "pending"; readonly accept: (message: IrodoriWorkerMessage) => IrodoriSynthesis }
  | { readonly state: "done"; readonly wav: Uint8Array }
  | { readonly state: "failed"; readonly code: "tts-worker-failed" };

export interface IrodoriProtocol {
  parseWorkerLine(line: string): IrodoriWorkerMessage | null;
  workerArgs(launch: IrodoriLaunch): readonly string[];
  synthesizeLine(id: string, text: string, speakerStyleId: number): string;
  createSynthesis(id: string): IrodoriSynthesis;
}

export interface IrodoriWorkerPorts {
  launch(): IrodoriLaunch | null;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly scheduler: Scheduler;
  readonly protocol: IrodoriProtocol;
}

export interface IrodoriWorker extends TtsEnginePort {
  spawn(): Result<EngineHandle, "tts-engine-missing">;
  failed(): boolean;
}

type Phase = "starting" | "ready" | "closed";
type Child = ChildProcessByStdio<Writable, Readable, null>;
type SynthesisRequest = { readonly text: string; readonly speakerStyleId: number };
type SynthesisResult = Result<TtsSynthesis, TtsFailure>;
type Job = { readonly accept: (message: IrodoriWorkerMessage) => void; readonly fail: () => void };
type Session = {
  readonly child: Child;
  readonly closed: Promise<void>;
  readonly ready: () => boolean;
  readonly request: (request: SynthesisRequest) => Promise<SynthesisResult>;
  readonly close: (graceMs: number) => void;
  readonly abort: () => void;
};

const MISSING: Result<EngineHandle, "tts-engine-missing"> = { ok: false, code: "tts-engine-missing" };
const FAILED: SynthesisResult = { ok: false, code: "tts-worker-failed" };
const NEWLINE = 0x0a;

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

const isRunnable = (launch: IrodoriLaunch): boolean =>
  isAbsolute(launch.executable) &&
  isAbsolute(launch.modelPath) &&
  isFile(launch.executable) &&
  isFile(launch.modelPath);

const isRunning = (child: Child): boolean => child.exitCode === null && child.signalCode === null;

const childEnv = (launch: IrodoriLaunch, env: IrodoriWorkerPorts["env"]): Readonly<Record<string, string>> => ({
  ...Object.fromEntries(
    IRODORI.passEnvKeys.flatMap((key): [string, string][] => {
      const value = env[key];
      return value === undefined ? [] : [[key, value]];
    }),
  ),
  ...IRODORI.workerEnv,
  [IRODORI.modelDirEnv]: launch.modelDir,
});

export const createIrodoriWorker = (ports: IrodoriWorkerPorts): IrodoriWorker => {
  const { protocol, scheduler } = ports;
  const currentRef: { current: Session | null } = { current: null };
  const failedRef: { current: boolean } = { current: false };
  const idRef: { current: number } = { current: 0 };
  const queueRef: { current: Promise<void> } = { current: Promise.resolve() };

  const startSession = (launch: IrodoriLaunch): Session => {
    const child = spawn(launch.executable, protocol.workerArgs(launch), {
      shell: false,
      stdio: ["pipe", "pipe", "ignore"],
      env: childEnv(launch, ports.env),
    });
    const phaseRef: { current: Phase } = { current: "starting" };
    const restRef: { current: Buffer } = { current: Buffer.alloc(0) };
    const jobRef: { current: Job | null } = { current: null };

    const markFailed = (): void => {
      if (currentRef.current?.child === child) failedRef.current = true;
    };

    const onClosed = (): void => {
      phaseRef.current = "closed";
      markFailed();
      jobRef.current?.fail();
    };

    const closed = new Promise<void>((resolve) => {
      child.once("close", () => {
        onClosed();
        resolve();
      });
      child.once("error", () => {
        onClosed();
        resolve();
      });
    });

    const close = (graceMs: number): void => {
      phaseRef.current = "closed";
      if (!isRunning(child)) return;
      const cancel = scheduler.after(graceMs, () => child.kill("SIGKILL"));
      child.kill("SIGTERM");
      void closed.then(cancel);
    };

    const abort = (): void => {
      markFailed();
      close(TTS.killGraceMs);
      jobRef.current?.fail();
    };

    const onLine = (line: string): void => {
      if (phaseRef.current === "closed") return;
      const message = protocol.parseWorkerLine(line);
      if (message === null) return abort();
      switch (message.type) {
        case "ready":
          if (message.protocol !== IRODORI.protocol || message.sampleRate !== IRODORI.sampleRate) return abort();
          phaseRef.current = "ready";
          return;
        case "fatal":
          return abort();
        case "chunk":
        case "progress":
        case "end":
        case "error":
        case "other":
          return jobRef.current?.accept(message);
      }
    };

    const onData = (chunk: Buffer): void => {
      if (phaseRef.current === "closed") return;
      const data = Buffer.concat([restRef.current, chunk]);
      const last = data.lastIndexOf(NEWLINE);
      const lines = last === -1 ? [] : data.subarray(0, last).toString("utf8").split("\n");
      restRef.current = data.subarray(last + 1);
      const oversized =
        restRef.current.length > IRODORI.maxLineBytes ||
        lines.some((line) => Buffer.byteLength(line) > IRODORI.maxLineBytes);
      if (oversized) return abort();
      for (const line of lines) onLine(line);
    };

    const request = ({ text, speakerStyleId }: SynthesisRequest): Promise<SynthesisResult> =>
      new Promise((resolve) => {
        idRef.current = idRef.current + 1;
        const id = String(idRef.current);
        const synthesisRef = { current: protocol.createSynthesis(id) };
        const cancelTimerRef = { current: (): void => undefined };
        const settle = (result: SynthesisResult): void => {
          cancelTimerRef.current();
          jobRef.current = null;
          resolve(result);
        };
        const arm = (): void => {
          cancelTimerRef.current();
          cancelTimerRef.current = scheduler.after(IRODORI.silenceTimeoutMs, () => {
            settle({ ok: false, code: "tts-timeout" });
            close(TTS.killGraceMs);
          });
        };
        const accept = (message: IrodoriWorkerMessage): void => {
          const state = synthesisRef.current;
          if (state.state !== "pending") return;
          const next = state.accept(message);
          synthesisRef.current = next;
          switch (next.state) {
            case "pending":
              return arm();
            case "done":
              return settle({ ok: true, value: { wav: next.wav, timeline: null } });
            case "failed":
              return settle({ ok: false, code: next.code });
          }
        };
        jobRef.current = { accept, fail: () => settle(FAILED) };
        arm();
        child.stdin.write(`${protocol.synthesizeLine(id, text, speakerStyleId)}\n`);
      });

    child.stdin.on("error", () => undefined);
    child.stdout.on("data", onData);
    return { child, closed, ready: () => phaseRef.current === "ready", request, close, abort };
  };

  const spawnWorker = (): Result<EngineHandle, "tts-engine-missing"> => {
    const launch = ports.launch();
    if (launch === null || !isRunnable(launch)) return MISSING;
    currentRef.current?.abort();
    failedRef.current = false;
    const session = startSession(launch);
    currentRef.current = session;
    return {
      ok: true,
      value: {
        stop: async (graceMs) => {
          if (!isRunning(session.child)) return;
          session.close(graceMs);
          await session.closed;
        },
      },
    };
  };

  const enqueue = (run: () => Promise<SynthesisResult>): Promise<SynthesisResult> => {
    const result = queueRef.current.then(run);
    queueRef.current = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };

  return {
    id: "irodori",
    spawn: spawnWorker,
    failed: () => failedRef.current,
    health: async () => currentRef.current?.ready() === true,
    listStyleIds: async () => {
      const voiceFilePath = ports.launch()?.voiceFilePath ?? "";
      return {
        ok: true,
        value: voiceFilePath === "" ? [IRODORI.styleNone] : [IRODORI.styleCustom, IRODORI.styleNone],
      };
    },
    synthesize: (request) =>
      enqueue(async () => {
        const session = currentRef.current;
        return session === null || !session.ready() ? FAILED : session.request(request);
      }),
  };
};
