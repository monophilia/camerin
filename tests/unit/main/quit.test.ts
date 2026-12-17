import { setImmediate as macrotask } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";
import { TTS } from "../../../src/contract/types";
import { createQuitControl } from "../../../src/main/app/quit";
import type { QuitEvent } from "../../../src/main/app/quit";
import { createEngineLifecycle } from "../../../src/main/services/engine-lifecycle";

const ENGINE_PATH = "/engine/run";

type Deferred = { readonly promise: Promise<void>; resolve(): void; reject(): void };

const deferred = (): Deferred => {
  const handles: { resolve: () => void; reject: () => void } = { resolve: () => undefined, reject: () => undefined };
  const promise = new Promise<void>((resolve, reject) => {
    handles.resolve = resolve;
    handles.reject = () => reject(new Error("close-failed"));
  });
  return { promise, resolve: () => handles.resolve(), reject: () => handles.reject() };
};

type Closers = { readonly mcp: Promise<void>; readonly engine: Promise<void> };

const setup = (closers: Partial<Closers> = {}) => {
  const calls: string[] = [];
  const listeners: ((event: QuitEvent) => void)[] = [];
  const preventDefault = vi.fn();

  const emitBeforeQuit = (): void => {
    for (const listener of listeners) listener({ preventDefault });
  };
  const app = {
    on: (_event: "before-quit", listener: (event: QuitEvent) => void) => {
      listeners.push(listener);
    },
    quit: () => {
      calls.push("app.quit");
      emitBeforeQuit();
    },
  };

  const control = createQuitControl({
    app,
    stopTimers: () => {
      calls.push("timers");
    },
    closeMcp: () => {
      calls.push("mcp");
      return closers.mcp ?? Promise.resolve();
    },
    closeEngine: () => {
      calls.push("engine");
      return closers.engine ?? Promise.resolve();
    },
  });

  return { control, calls, preventDefault, emitBeforeQuit };
};

describe("createQuitControl", () => {
  it("before-quit は preventDefault せず、タイマー・MCP・エンジンの停止を、待たずに同期的にこの順で出す", () => {
    const { calls, preventDefault, emitBeforeQuit } = setup({ mcp: deferred().promise, engine: deferred().promise });
    emitBeforeQuit();
    expect(preventDefault).not.toHaveBeenCalled();
    expect(calls).toEqual(["timers", "mcp", "engine"]);
  });

  it("before-quit が重ねて来ても、停止は 1 回だけ出す", () => {
    const { calls, preventDefault, emitBeforeQuit } = setup();
    emitBeforeQuit();
    emitBeforeQuit();
    expect(preventDefault).not.toHaveBeenCalled();
    expect(calls).toEqual(["timers", "mcp", "engine"]);
  });

  it("before-quit の停止が失敗しても、未処理の拒否を出さない", async () => {
    const failing = deferred();
    const { emitBeforeQuit } = setup({ mcp: failing.promise, engine: failing.promise });
    const unhandled = vi.fn();
    process.once("unhandledRejection", unhandled);
    emitBeforeQuit();
    failing.reject();
    await macrotask();
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("トレイの終了は、MCP の停止を待ってからエンジンを止め、エンジンの停止を待ってから app.quit を呼ぶ", async () => {
    const mcp = deferred();
    const engine = deferred();
    const { control, calls } = setup({ mcp: mcp.promise, engine: engine.promise });
    const quitting = control.requestQuit();
    const afterRequest = [...calls];
    mcp.resolve();
    await macrotask();
    const afterMcp = [...calls];
    engine.resolve();
    await quitting;
    expect([afterRequest, afterMcp]).toEqual([
      ["timers", "mcp"],
      ["timers", "mcp", "engine"],
    ]);
    expect(calls).toEqual(["timers", "mcp", "engine", "app.quit"]);
  });

  it("トレイの終了の後に before-quit が来ても、preventDefault せず、停止を重ねて出さない", async () => {
    const { control, calls, preventDefault } = setup();
    await control.requestQuit();
    expect(preventDefault).not.toHaveBeenCalled();
    expect(calls).toEqual(["timers", "mcp", "engine", "app.quit"]);
  });

  it("トレイの終了で MCP の停止が失敗しても、エンジンを止めて app.quit まで進む", async () => {
    const failing = deferred();
    const { control, calls } = setup({ mcp: failing.promise });
    failing.reject();
    await control.requestQuit();
    expect(calls).toEqual(["timers", "mcp", "engine", "app.quit"]);
  });

  it("トレイの終了を重ねて押しても、停止と app.quit は 1 回だけ", async () => {
    const { control, calls } = setup();
    await Promise.all([control.requestQuit(), control.requestQuit()]);
    expect(calls).toEqual(["timers", "mcp", "engine", "app.quit"]);
  });

  it("起動の途中（spawn 済みで health 待ち）に before-quit が来ると、spawn 済みのエンジンに停止の合図が同期的に出て、その後の起動の要求は spawn しない", async () => {
    const spawned: string[] = [];
    const graces: number[] = [];
    const lifecycle = createEngineLifecycle({
      health: () => Promise.resolve(false),
      failed: () => false,
      spawn: (path) => {
        spawned.push(path);
        return { ok: true, value: { stop: async (graceMs) => void graces.push(graceMs) } };
      },
      startTimeoutMs: TTS.engineStartTimeoutMs,
      clock: { now: () => 0 },
      scheduler: { after: () => () => undefined },
    });
    const listeners: ((event: QuitEvent) => void)[] = [];
    createQuitControl({
      app: { on: (_event, listener) => void listeners.push(listener), quit: () => undefined },
      stopTimers: () => undefined,
      closeMcp: () => Promise.resolve(),
      closeEngine: () => lifecycle.shutdown(),
    });
    void lifecycle.ensureRunning(ENGINE_PATH);
    await macrotask();
    for (const listener of listeners) listener({ preventDefault: vi.fn() });
    const signalled = [...graces];
    const again = await lifecycle.ensureRunning(ENGINE_PATH);
    expect(signalled).toEqual([TTS.killGraceMs]);
    expect(again.ok).toBe(false);
    expect(spawned).toEqual([ENGINE_PATH]);
  });

  it("ウィンドウの close を通すのは、終了が始まってから（before-quit の後、またはトレイの終了の停止が済んだ後）だけ", async () => {
    const trayCase = setup();
    const beforeQuitCase = setup();
    const initial = [trayCase.control.allowsWindowClose(), beforeQuitCase.control.allowsWindowClose()];
    beforeQuitCase.emitBeforeQuit();
    const engine = deferred();
    const pendingCase = setup({ engine: engine.promise });
    const pending = pendingCase.control.requestQuit();
    const whileStopping = pendingCase.control.allowsWindowClose();
    engine.resolve();
    await pending;
    await trayCase.control.requestQuit();
    expect(initial).toEqual([false, false]);
    expect(beforeQuitCase.control.allowsWindowClose()).toBe(true);
    expect(whileStopping).toBe(false);
    expect([pendingCase.control.allowsWindowClose(), trayCase.control.allowsWindowClose()]).toEqual([true, true]);
  });
});
