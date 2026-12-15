import { setImmediate as macrotask } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { IRODORI, TTS } from "../../../src/contract/types";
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
  readonly gateHealth: boolean;
  readonly startTimeoutMs: number;
};

type FakeProcess = { readonly index: number; readonly bootedAt: number; alive: boolean };

const BASE_SCENARIO: Scenario = {
  externalUp: false,
  bootMs: 1000,
  executable: true,
  stopMs: 0,
  gateHealth: false,
  startTimeoutMs: TTS.engineStartTimeoutMs,
};

const CLOSED = { ok: false, code: "tts-engine-missing" } as const;

const setup = (overrides: Partial<Scenario>) => {
  const scenario: Scenario = { ...BASE_SCENARIO, ...overrides };
  const time = createFakeTime();
  const processes: FakeProcess[] = [];
  const events: string[] = [];
  const stopGraces: number[] = [];
  const gate: { open: boolean; waiting: (() => void)[] } = { open: !scenario.gateHealth, waiting: [] };

  const probe = (): boolean =>
    scenario.externalUp || processes.some((fake) => fake.alive && time.clock.now() >= fake.bootedAt);

  const health = (): Promise<boolean> =>
    gate.open
      ? Promise.resolve(probe())
      : new Promise<boolean>((resolve) => {
          gate.waiting.push(() => resolve(probe()));
        });

  const releaseHealth = (): void => {
    gate.open = true;
    for (const answer of gate.waiting.splice(0)) answer();
  };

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

  const worker = { failed: false };
  const life = createEngineLifecycle({
    health,
    failed: () => worker.failed,
    spawn,
    startTimeoutMs: scenario.startTimeoutMs,
    clock: time.clock,
    scheduler: time.scheduler,
  });
  const crashAll = (): void => {
    for (const fake of processes) fake.alive = false;
  };
  const markFailed = (): void => {
    worker.failed = true;
  };

  return { life, time, processes, events, stopGraces, crashAll, releaseHealth, markFailed };
};

const stopCount = (events: readonly string[]): number => events.filter((event) => event.startsWith("stop:")).length;

const settledOrPending = <T>(promise: Promise<T>): Promise<T | "pending"> =>
  Promise.race([promise, macrotask().then(() => "pending" as const)]);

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

  it.each([
    { name: "応答が false", overrides: { bootMs: 0 } },
    { name: "応答が true（ほかのエンジンが動いている）", overrides: { externalUp: true } },
  ])("最初の health の応答を待っている間に終了すると、$name でもエンジンを起動せず、external とも判定せず、起動の要求は失敗で返る", async ({ overrides }) => {
    const { life, processes, releaseHealth } = setup({ ...overrides, gateHealth: true });
    const pending = life.ensureRunning(ENGINE_PATH);
    await macrotask();
    const down = life.shutdown();
    releaseHealth();
    const result = await pending;
    await down;
    expect([result, processes.length, life.ownership()]).toEqual([CLOSED, 0, "stopped"]);
  });

  it("終了した後の起動の要求は、health が false でもエンジンを起動せず、失敗で返る", async () => {
    const { life, processes } = setup({ bootMs: 0 });
    expect(await life.ensureRunning(ENGINE_PATH)).toEqual({ ok: true, value: "owned" });
    await life.shutdown();
    const again = await life.ensureRunning(ENGINE_PATH);
    expect([again, processes.length, life.ownership()]).toEqual([CLOSED, 1, "stopped"]);
  });

  it("起動の途中（spawn 済みで health 待ち）で shutdown を呼ぶと、待たずに停止の合図が出て、起動の要求は失敗で返り、その後も起動しない", async () => {
    const { life, time, events, processes } = setup({ bootMs: TTS.engineStartTimeoutMs });
    const pending = life.ensureRunning(ENGINE_PATH);
    await time.advance(TTS.healthPollMs + 1);
    const down = life.shutdown();
    const signalled = [...events];
    await time.advance(TTS.healthPollMs);
    const outcome = await settledOrPending(pending);
    await down;
    const again = await settledOrPending(life.ensureRunning(ENGINE_PATH));
    expect(signalled).toEqual(["spawn:0", "stop:0"]);
    expect([outcome, again]).toEqual([CLOSED, CLOSED]);
    expect([processes.length, life.ownership(), stopCount(events)]).toEqual([1, "stopped", 1]);
  });

  it("tm-lifecycle-timeout-arg: 起動待ちの時間は引数で決まり、その時間の間に使える状態になれば owned、過ぎれば止めて tts-start-timeout", async () => {
    const timeoutMs = IRODORI.readyTimeoutMs;
    const inTimeRun = setup({ startTimeoutMs: timeoutMs, bootMs: timeoutMs - 1 });
    const inTimePending = inTimeRun.life.ensureRunning(ENGINE_PATH);
    await inTimeRun.time.advance(timeoutMs);
    const inTime = await settledOrPending(inTimePending);
    const lateRun = setup({ startTimeoutMs: timeoutMs, bootMs: Number.POSITIVE_INFINITY });
    const latePending = lateRun.life.ensureRunning(ENGINE_PATH);
    await lateRun.time.advance(timeoutMs - 1);
    const stopsBefore = stopCount(lateRun.events);
    await lateRun.time.advance(1);
    const late = await settledOrPending(latePending);
    expect(stopsBefore).toBe(0);
    expect([inTime, late]).toEqual([
      { ok: true, value: "owned" },
      { ok: false, code: "tts-start-timeout" },
    ]);
    expect([lateRun.life.ownership(), stopCount(lateRun.events)]).toEqual(["stopped", 1]);
  });

  it("tm-lifecycle-stop: stop は自分が起動したエンジンを止めて stopped に戻し、その後の起動の要求はもう一度起動する。shutdown の後は起動しない", async () => {
    const { life, time, processes, events } = setup({ bootMs: 1000 });
    const first = life.ensureRunning(ENGINE_PATH);
    await time.advance(1000);
    await first;
    await life.stop();
    const afterStop = life.ownership();
    const stopsAfterStop = stopCount(events);
    const second = life.ensureRunning(ENGINE_PATH);
    await time.advance(1000);
    const secondResult = await settledOrPending(second);
    await life.shutdown();
    const afterShutdown = await life.ensureRunning(ENGINE_PATH);
    const spawns = processes.length;
    expect({ afterStop, spawns, afterShutdown }).toEqual({ afterStop: "stopped", spawns: 2, afterShutdown: CLOSED });
    expect([stopsAfterStop, secondResult]).toEqual([1, { ok: true, value: "owned" }]);
  });

  it("tm-lifecycle-failed-fast: 起動待ちの時間が長くても、failed が true になったら、期限を待たずにエンジンを止めて tts-worker-failed", async () => {
    const { life, time, events, markFailed } = setup({
      startTimeoutMs: IRODORI.readyTimeoutMs,
      bootMs: Number.POSITIVE_INFINITY,
    });
    const startedAt = time.clock.now();
    const pending = life.ensureRunning(ENGINE_PATH);
    await time.advance(100);
    markFailed();
    await time.advance(TTS.healthPollMs - 100);
    const result = await settledOrPending(pending);
    const stops = stopCount(events);
    expect({ result, waitedMs: time.clock.now() - startedAt, stops }).toEqual({
      result: { ok: false, code: "tts-worker-failed" },
      waitedMs: 500,
      stops: 1,
    });
    expect(life.ownership()).toBe("stopped");
  });

  it("tm-lifecycle-stop-while-starting: 起動待ちの間に stop を呼ぶと、その起動は期限を待たずに終わり、新しい起動のプロセスには触れず、次の起動の要求はもう一度 spawn して owned になる", async () => {
    const { life, time, events, processes } = setup({ bootMs: 1000 });
    const first = life.ensureRunning(ENGINE_PATH);
    await time.advance(TTS.healthPollMs + 1);
    const stopping = life.stop();
    const second = life.ensureRunning(ENGINE_PATH);
    await time.advance(TTS.healthPollMs);
    const firstResult = await settledOrPending(first);
    const third = life.ensureRunning(ENGINE_PATH);
    await time.advance(TTS.healthPollMs);
    const secondResult = await settledOrPending(second);
    const thirdResult = await settledOrPending(third);
    await stopping;
    const spawns = processes.length;
    expect({ spawns, second: secondResult }).toEqual({ spawns: 2, second: { ok: true, value: "owned" } });
    expect({
      first: firstResult,
      third: thirdResult,
      stops: stopCount(events),
      alive: processes.map((fake) => fake.alive),
    }).toEqual({ first: CLOSED, third: { ok: true, value: "owned" }, stops: 1, alive: [false, true] });
  });
});
