import { afterEach, describe, expect, it, vi } from "vitest";
import type { StageFrame, StageHandles } from "../../../src/contract/types";
import { createCharacterRuntime } from "../../../src/renderer/app/character-runtime";

const runtimeDeps = (canvas: HTMLElement) => ({
  canvas,
  audio: { start: async () => null },
  rng: () => 0.5,
  bubble: () => undefined,
  volume: () => 1,
  fetchSpeech: async () => null,
});

const fakeStage = () => {
  const visible: boolean[] = [];
  const frames: { current: ((dtMs: number) => StageFrame) | null } = { current: null };
  const handles: StageHandles = {
    rig: { setMouth: () => undefined, setExpression: () => undefined, setBlink: () => undefined, setPointer: () => undefined },
    isCharacterHit: () => true,
    setVisible: (value) => {
      visible.push(value);
    },
    setOnBattery: () => undefined,
    setFraming: () => undefined,
    setBottomInset: () => undefined,
    run: (frame) => {
      frames.current = frame;
    },
    loadModel: async () => ({ ok: true, value: true }),
  };
  return { handles, visible, frames };
};

const listenerCount = (target: EventTarget, type: string) => {
  const added = vi.spyOn(target, "addEventListener");
  const removed = vi.spyOn(target, "removeEventListener");
  return (): number => added.mock.calls.filter(([name]) => name === type).length - removed.mock.calls.filter(([name]) => name === type).length;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("CharacterRuntime の stop", () => {
  it("ステージが無い runtime は、stop で requestAnimationFrame のループを取り消し、canvas・window・document のリスナーを外す", () => {
    const waiting = new Map<number, () => void>();
    const next = { current: 1 };
    vi.stubGlobal("requestAnimationFrame", (callback: () => void): number => {
      const handle = next.current;
      next.current += 1;
      waiting.set(handle, callback);
      return handle;
    });
    vi.stubGlobal("cancelAnimationFrame", (handle: number): void => {
      waiting.delete(handle);
    });
    const canvas = document.createElement("canvas");
    const clicks = listenerCount(canvas, "click");
    const pointers = listenerCount(window, "pointermove");
    const visibility = listenerCount(document, "visibilitychange");
    const runtime = createCharacterRuntime(null, runtimeDeps(canvas));

    runtime.start();
    const started = { frames: waiting.size, clicks: clicks(), pointers: pointers(), visibility: visibility() };
    runtime.stop();

    expect(started).toEqual({ frames: 1, clicks: 1, pointers: 1, visibility: 1 });
    expect({ frames: waiting.size, clicks: clicks(), pointers: pointers(), visibility: visibility() }).toEqual({
      frames: 0,
      clicks: 0,
      pointers: 0,
      visibility: 0,
    });
  });

  it("ステージで回す runtime は、stop でステージを見えなくしてフレームを止め、canvas のリスナーを外す", () => {
    const stage = fakeStage();
    const canvas = document.createElement("canvas");
    const clicks = listenerCount(canvas, "click");
    const runtime = createCharacterRuntime(stage.handles, runtimeDeps(canvas));

    runtime.start();
    const driven = stage.frames.current !== null;
    runtime.stop();

    expect({ driven, visible: stage.visible.at(-1), clicks: clicks() }).toEqual({ driven: true, visible: false, clicks: 0 });
  });
});
