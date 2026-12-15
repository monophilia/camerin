import { setImmediate as macrotask } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { TTS } from "../../../src/contract/types";
import type { Clock, EngineHandle, Result, Scheduler } from "../../../src/contract/types";
import { createEngineLifecycle } from "../../../src/main/services/engine-lifecycle";

const ENGINE_PATH = "/engine/run";

type Timer = { readonly id: number; readonly at: number; readonly run: () => void };

const createFakeTime = () => {
  const timers: Timer[] = [];
  const state = { now: 0, lastId: 0 };

  const clock: Clock = { now: () => state.now };
  const scheduler: Scheduler = {
    after: (ms, run) => {
      state.lastId += 1;
      const timer: Timer = { id: state.lastId, at: state.now + ms, run };
      timers.push(timer);
      return () => {
        const index = timers.indexOf(timer);
        if (index >= 0) timers.splice(index, 1);
      };
    },
  };

  const sleep = (ms: number): Promise<void> =>
    ms <= 0
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          scheduler.after(ms, resolve);
        });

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

  return { clock, scheduler, sleep, advance };
};

type Scenario = {
  readonly externalUp: boolean;
  readonly bootMs: number;
  readonly executable: boolean;
  readonly stopMs: number;
};

type FakeProcess = { readonly index: number; readonly bootedAt: number; alive: boolean };

const BASE_SCENARIO: Scenario = { externalUp: false, bootMs: 1000, executable: true, stopMs: 0 };

const setup = (overrides: Partial<Scenario>) => {
  const scenario: Scenario = { ...BASE_SCENARIO, ...overrides };
  const time = createFakeTime();
  const processes: FakeProcess[] = [];
  const events: string[] = [];
  const stopGraces: number[] = [];

  const health = async (): Promise<boolean> =>
    scenario.externalUp || processes.some((fake) => fake.alive && time.clock.now() >= fake.bootedAt);

  const spawn = (): Result<EngineHandle, "tts-engine-missing"> => {
    if (!scenario.executable) return { ok: false, code: "tts-engine-missing" };
    const fake: FakeProcess = {
      index: processes.length,
      bootedAt: time.clock.now() + scenario.bootMs,
      alive: true,
    };
    processes.push(fake);
    events.push(`spawn:${fake.index}`);
    return {
      ok: true,
      value: {
        stop: async (graceMs) => {
          stopGraces.push(graceMs);
          events.push(`stop:${fake.index}`);
          await time.sleep(scenario.stopMs);
          fake.alive = false;
          events.push(`stopped:${fake.index}`);
        },
      },
    };
  };

  const life = createEngineLifecycle({ health, spawn, clock: time.clock, scheduler: time.scheduler });
  const crashAll = (): void => {
    for (const fake of processes) fake.alive = false;
  };

  return { life, time, processes, events, stopGraces, crashAll };
};

const stopCount = (events: readonly string[]): number => events.filter((event) => event.startsWith("stop:")).length;

describe("engine-lifecycle", () => {
  it("すでに動いているエンジンは external で、起動も停止もしない", async () => {
    const { life, time, processes, events } = setup({ externalUp: true });
    const result = await life.ensureRunning(ENGINE_PATH);
    life.noteUse();
    await time.advance(TTS.idleShutdownMs * 2);
    await life.shutdown();
    const ownership = life.ownership();
    const spawnCalls = processes.length;
    const stopCalls = stopCount(events);
    expect(result).toEqual({ ok: true, value: "external" });
    expect([ownership, spawnCalls, stopCalls]).toEqual(["external", 0, 0]);
  });

  it("自分で起動したエンジンは、最後の使用から idleShutdownMs で止まる。その 1 ミリ秒前は止まらない", async () => {
    const { life, time, events, stopGraces } = setup({ bootMs: 1000 });
    const ensured = life.ensureRunning(ENGINE_PATH);
    await time.advance(1000);
    expect(await ensured).toEqual({ ok: true, value: "owned" });
    life.noteUse();
    await time.advance(5000);
    life.noteUse();
    await time.advance(TTS.idleShutdownMs - 1);
    const stopsBefore = stopCount(events);
    await time.advance(1);
    const stopsAt = stopCount(events);
    expect([stopsBefore, stopsAt]).toEqual([0, 1]);
    expect([life.ownership(), stopGraces]).toEqual(["stopped", [TTS.killGraceMs]]);
  });

  it("起動に成功した時点を使用に数え、noteUse が無くても idleShutdownMs で止まる", async () => {
    const { life, time, events } = setup({ bootMs: 1000 });
    const ensured = life.ensureRunning(ENGINE_PATH);
    await time.advance(1000);
    await ensured;
    await time.advance(TTS.idleShutdownMs - 1);
    const stopsBefore = stopCount(events);
    await time.advance(1);
    expect([stopsBefore, stopCount(events)]).toEqual([0, 1]);
  });

  it("実行ファイルが無いと tts-engine-missing", async () => {
    const { life, processes } = setup({ executable: false });
    expect(await life.ensureRunning("/none")).toEqual({ ok: false, code: "tts-engine-missing" });
    expect([life.ownership(), processes.length]).toEqual(["stopped", 0]);
  });

  it("起動したエンジンが応答しないと tts-start-timeout で、起動したプロセスを止める", async () => {
    const { life, time, events, stopGraces } = setup({ bootMs: Number.POSITIVE_INFINITY });
    const pending = life.ensureRunning(ENGINE_PATH);
    await time.advance(TTS.engineStartTimeoutMs - 1);
    const stopsBefore = stopCount(events);
    await time.advance(1);
    const result = await pending;
    const stopCalls = stopCount(events);
    expect(stopsBefore).toBe(0);
    expect([result, stopCalls]).toEqual([{ ok: false, code: "tts-start-timeout" }, 1]);
    expect([life.ownership(), stopGraces]).toEqual(["stopped", [TTS.killGraceMs]]);
  });

  it("同時に 2 回起動を求めても、プロセスは 1 つだけ起動する", async () => {
    const { life, time, processes } = setup({ bootMs: 1000 });
    const first = life.ensureRunning(ENGINE_PATH);
    const second = life.ensureRunning(ENGINE_PATH);
    await time.advance(1000);
    const results = await Promise.all([first, second]);
    const spawnCalls = processes.length;
    expect(results).toEqual([
      { ok: true, value: "owned" },
      { ok: true, value: "owned" },
    ]);
    expect(spawnCalls).toBe(1);
  });

  it("起動したエンジンが応答しなくなったら、古いプロセスの停止を待ってから起動し直す", async () => {
    const { life, time, events, crashAll } = setup({ bootMs: 1000, stopMs: 100 });
    const first = life.ensureRunning(ENGINE_PATH);
    await time.advance(1000);
    await first;
    crashAll();
    const second = life.ensureRunning(ENGINE_PATH);
    await time.advance(100 + 1000);
    expect(await second).toEqual({ ok: true, value: "owned" });
    expect(events).toEqual(["spawn:0", "stop:0", "stopped:0", "spawn:1"]);
  });

  it("自分で止めている途中のエンジンは external とみなさず、停止の完了を待ってから起動し直す", async () => {
    const { life, time, events } = setup({ bootMs: 1000, stopMs: 100 });
    const first = life.ensureRunning(ENGINE_PATH);
    await time.advance(1000);
    await first;
    life.noteUse();
    await time.advance(TTS.idleShutdownMs);
    const again = life.ensureRunning(ENGINE_PATH);
    await time.advance(100 + 1000);
    expect(await again).toEqual({ ok: true, value: "owned" });
    expect(events).toEqual(["spawn:0", "stop:0", "stopped:0", "spawn:1"]);
  });
});
