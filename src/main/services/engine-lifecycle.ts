import { TTS } from "../../contract/types";
import type { Clock, EngineHandle, EngineOwnership, Result, Scheduler, TtsFailure } from "../../contract/types";

export interface EngineLifecyclePorts {
  health(): Promise<boolean>;
  failed(): boolean;
  spawn(path: string): Result<EngineHandle, "tts-engine-missing">;
  readonly startTimeoutMs: number;
  readonly clock: Clock;
  readonly scheduler: Scheduler;
}

export interface EngineLifecycle {
  ensureRunning(path: string): Promise<Result<EngineOwnership, TtsFailure>>;
  noteUse(): void;
  stop(): Promise<void>;
  shutdown(): Promise<void>;
  ownership(): EngineOwnership;
}

type EnsureResult = Result<EngineOwnership, TtsFailure>;
type StartOutcome = "ready" | "failed" | "timeout" | "superseded";

const CLOSED: EnsureResult = { ok: false, code: "tts-engine-missing" };

export const createEngineLifecycle = (ports: EngineLifecyclePorts): EngineLifecycle => {
  const closedRef: { current: boolean } = { current: false };
  const generationRef: { current: number } = { current: 0 };
  const ownershipRef: { current: EngineOwnership } = { current: "stopped" };
  const handleRef: { current: EngineHandle | null } = { current: null };
  const startRef: { current: Promise<EnsureResult> | null } = { current: null };
  const stopRef: { current: Promise<void> } = { current: Promise.resolve() };
  const cancelIdleRef: { current: (() => void) | null } = { current: null };

  const superseded = (generation: number): boolean => closedRef.current || generationRef.current !== generation;

  const cancelIdle = (): void => {
    cancelIdleRef.current?.();
    cancelIdleRef.current = null;
  };

  const stopOwned = (): Promise<void> => {
    const handle = handleRef.current;
    if (handle === null) return stopRef.current;
    cancelIdle();
    handleRef.current = null;
    ownershipRef.current = "stopped";
    stopRef.current = handle.stop(TTS.killGraceMs);
    return stopRef.current;
  };

  const noteUse = (): void => {
    if (ownershipRef.current !== "owned") return;
    cancelIdle();
    cancelIdleRef.current = ports.scheduler.after(TTS.idleShutdownMs, () => {
      void stopOwned();
    });
  };

  const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      ports.scheduler.after(ms, resolve);
    });

  const waitStarted = async (deadline: number, generation: number): Promise<StartOutcome> => {
    const healthy = await ports.health();
    if (superseded(generation)) return "superseded";
    if (healthy) return "ready";
    if (ports.failed()) return "failed";
    if (ports.clock.now() >= deadline) return "timeout";
    await sleep(TTS.healthPollMs);
    return waitStarted(deadline, generation);
  };

  const start = async (path: string, generation: number): Promise<EnsureResult> => {
    await stopRef.current;
    if (superseded(generation)) return CLOSED;
    const healthy = await ports.health();
    if (superseded(generation)) return CLOSED;
    if (healthy) {
      ownershipRef.current = ownershipRef.current === "owned" ? "owned" : "external";
      noteUse();
      return { ok: true, value: ownershipRef.current };
    }
    await stopOwned();
    if (superseded(generation)) return CLOSED;
    ownershipRef.current = "stopped";
    const spawned = ports.spawn(path);
    if (!spawned.ok) return { ok: false, code: spawned.code };
    handleRef.current = spawned.value;
    ownershipRef.current = "starting";
    const outcome = await waitStarted(ports.clock.now() + ports.startTimeoutMs, generation);
    if (outcome === "superseded") return CLOSED;
    if (outcome === "failed") {
      await stopOwned();
      return { ok: false, code: "tts-worker-failed" };
    }
    if (outcome === "timeout") {
      await stopOwned();
      return { ok: false, code: "tts-start-timeout" };
    }
    ownershipRef.current = "owned";
    noteUse();
    return { ok: true, value: "owned" };
  };

  const stop = (): Promise<void> => {
    generationRef.current += 1;
    startRef.current = null;
    return stopOwned();
  };

  const shutdown = (): Promise<void> => {
    closedRef.current = true;
    return stopOwned();
  };

  const ensureRunning = (path: string): Promise<EnsureResult> => {
    if (closedRef.current) return Promise.resolve(CLOSED);
    if (startRef.current !== null) return startRef.current;
    const running: Promise<EnsureResult> = start(path, generationRef.current).finally(() => {
      if (startRef.current === running) startRef.current = null;
    });
    startRef.current = running;
    return running;
  };

  return { ensureRunning, noteUse, stop, shutdown, ownership: () => ownershipRef.current };
};
