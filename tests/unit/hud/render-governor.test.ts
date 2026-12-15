import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, onTestFinished } from "vitest";
import { createRenderGovernor } from "../../../src/renderer/scene/render-governor";

const POLL_MS = 10;
const HIDDEN_OBSERVE_MS = 150;
const LOOP_WAIT_MS = 2000;

type Visibility = "visible" | "hidden";

const setVisibility = (state: Visibility): void => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const waitUntil = async (done: () => boolean, timeoutMs: number): Promise<void> => {
  if (done() || timeoutMs <= 0) return;
  await sleep(POLL_MS);
  await waitUntil(done, timeoutMs - POLL_MS);
};

const makeGovernor = (initial: Visibility) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => initial });
  const engine = new NullEngine();
  const scene = new Scene(engine);
  new FreeCamera("camera", Vector3.Zero(), scene);
  onTestFinished(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    scene.dispose();
    engine.dispose();
  });
  const frames = { current: 0 };
  const governor = createRenderGovernor(engine, scene);
  governor.run(() => {
    frames.current += 1;
    return "idle";
  });
  return { frames };
};

describe("render-governor のページの可視状態", () => {
  it("ページが hidden になると描画ループが止まり、visible に戻ると再開する", async () => {
    const { frames } = makeGovernor("visible");
    await waitUntil(() => frames.current > 0, LOOP_WAIT_MS);
    setVisibility("hidden");
    const framesAtHide = frames.current;
    await sleep(HIDDEN_OBSERVE_MS);
    const framesWhileHidden = frames.current - framesAtHide;
    setVisibility("visible");
    await waitUntil(() => frames.current > framesAtHide, LOOP_WAIT_MS);

    expect([framesAtHide > 0, framesWhileHidden, frames.current > framesAtHide]).toEqual([true, 0, true]);
  });

  it("hidden のまま始まったページでは描画ループが回らず、visible になると回り始める", async () => {
    const { frames } = makeGovernor("hidden");
    await sleep(HIDDEN_OBSERVE_MS);
    const framesWhileHidden = frames.current;
    setVisibility("visible");
    await waitUntil(() => frames.current > 0, LOOP_WAIT_MS);

    expect([framesWhileHidden, frames.current > 0]).toEqual([0, true]);
  });
});
