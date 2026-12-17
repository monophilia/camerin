import { describe, expect, it } from "vitest";
import type { RenderLoad, RigPose, StageFrame } from "../../../src/contract/types";
import { createFrameGovernor, pixelRatio, shouldRender } from "../../../src/renderer/rig/governor";

const POSE: RigPose = {
  state: "front",
  view: "front",
  visible: true,
  anchorXRatio: 0.5,
  offsetYPx: 0,
  scaleMul: 1,
  walkPhase: 0,
  walkAmp: 0,
  bodyLeanDeg: 0,
  headYawBias: 0,
  velX: 0,
  peekEdge: "none",
  peekSlidePx: 0,
  peekTiltRad: 0,
  handsAlpha: 0,
  tapBounce: 0,
};

type FrameCallback = (nowMs: number) => void;

const makeHarness = (load: RenderLoad = "active") => {
  const pending = new Map<number, FrameCallback>();
  const page = { visible: true };
  const visibilityListeners: (() => void)[] = [];
  const frameDts: number[] = [];
  const drawDts: number[] = [];
  const nextHandle = { value: 1 };
  const governor = createFrameGovernor({
    requestFrame: (callback) => {
      const handle = nextHandle.value;
      nextHandle.value += 1;
      pending.set(handle, callback);
      return handle;
    },
    cancelFrame: (handle) => {
      pending.delete(handle);
    },
    pageVisible: () => page.visible,
    onPageVisibility: (listener) => {
      visibilityListeners.push(listener);
    },
    draw: (_pose, dtMs) => {
      drawDts.push(dtMs);
    },
  });
  const frame = (dtMs: number): StageFrame => {
    frameDts.push(dtMs);
    return { load, pose: POSE };
  };
  const advance = (nowMs: number): void => {
    const callbacks = [...pending.values()];
    pending.clear();
    for (const callback of callbacks) callback(nowMs);
  };
  const setPageVisible = (visible: boolean): void => {
    page.visible = visible;
    for (const listener of visibilityListeners) listener();
  };
  return { governor, frame, advance, setPageVisible, pending, frameDts, drawDts };
};

describe("描画の間引き", () => {
  it("tr-governor-fps: 待機は 1000/30 ms、動作中は 1000/60 ms が過ぎた時だけ描く", () => {
    expect([
      shouldRender(33, 0, "idle"),
      shouldRender(34, 0, "idle"),
      shouldRender(16, 0, "active"),
      shouldRender(17, 0, "active"),
    ]).toEqual([false, true, false, true]);
  });

  it("tr-governor-ratio: 画素比は 1.5 が上限で、バッテリー駆動では 1.0", () => {
    expect([pixelRatio(2, false), pixelRatio(1.25, false), pixelRatio(2, true)]).toEqual([1.5, 1.25, 1]);
  });
});

describe("描画の停止と再開", () => {
  it("tr-governor-hidden: 見えなくすると、フレームの予約を取り消して frame も draw も呼ばず、戻すと再開する", () => {
    const harness = makeHarness();
    harness.governor.run(harness.frame);
    harness.advance(0);
    harness.advance(20);
    const staleCallbacks = [...harness.pending.values()];
    harness.governor.setVisible(false);
    const framesBefore = harness.frameDts.length;
    const drawsBefore = harness.drawDts.length;
    const pendingWhileHidden = harness.pending.size;
    harness.advance(40);
    for (const callback of staleCallbacks) callback(60);
    const frameCallsWhileHidden = harness.frameDts.length - framesBefore;
    const drawsWhileHidden = harness.drawDts.length - drawsBefore;
    harness.governor.setVisible(true);
    harness.advance(5000);
    const drawsAfterShow = harness.drawDts.length - drawsBefore;

    expect({ pendingWhileHidden, frameCallsWhileHidden, drawsWhileHidden, drawsAfterShow }).toEqual({
      pendingWhileHidden: 0,
      frameCallsWhileHidden: 0,
      drawsWhileHidden: 0,
      drawsAfterShow: 1,
    });
  });

  it("tr-governor-page-hidden: ページが見えなくなると止まり、見えるようになると、長い dt を渡さずに再開する", () => {
    const harness = makeHarness();
    harness.governor.run(harness.frame);
    harness.advance(0);
    harness.advance(20);
    harness.setPageVisible(false);
    const pendingWhileHidden = harness.pending.size;
    harness.setPageVisible(true);
    const framesBefore = harness.frameDts.length;
    harness.advance(60_000);
    const firstDt = harness.frameDts[framesBefore] ?? Number.POSITIVE_INFINITY;

    expect({ pendingWhileHidden, firstDtAfterResume: firstDt < 100 }).toEqual({
      pendingWhileHidden: 0,
      firstDtAfterResume: true,
    });
  });
});
