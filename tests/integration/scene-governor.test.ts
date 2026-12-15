import "@babylonjs/core/Animations/animatable";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { MorphTarget } from "@babylonjs/core/Morph/morphTarget";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { RENDER_POLICY } from "../../src/contract/types";
import { createRenderGovernor } from "../../src/renderer/scene/render-governor";
import { writeMorphInfluence } from "../../src/renderer/shared/babylon/morph-influence";

const makeEngineAndScene = (): { readonly engine: NullEngine; readonly scene: Scene } => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  onTestFinished(() => {
    scene.dispose();
    engine.dispose();
  });
  return { engine, scene };
};

const makeTarget = (): MorphTarget => new MorphTarget("mouth_a", 0, makeEngineAndScene().scene);

const read = (target: MorphTarget, value: number): number => {
  writeMorphInfluence(target, value);
  return target.influence;
};

const stubDisplay = (ratio: number): EventTarget => {
  const target = new EventTarget();
  vi.stubGlobal("window", target);
  vi.stubGlobal("devicePixelRatio", ratio);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  return target;
};

const moveToDisplay = (target: EventTarget, ratio: number): void => {
  vi.stubGlobal("devicePixelRatio", ratio);
  target.dispatchEvent(new Event("resize"));
};

const RUNNING_MS = 200;
const STOPPED_MS = 10_000;
const FIRST_FRAME_WAIT_MS = 100;
const MAX_RESUMED_DELTA_MS = 100;

describe("scene-governor", () => {
  it("ts-morph-write: モーフの影響度は 0 以上 1 以下に収めて書かれる", () => {
    const target = makeTarget();
    expect([read(target, 0.4), read(target, 1.7), read(target, -1)]).toEqual([0.4, 1, 0]);
  });

  it("window の resize で、解像度の倍率が現在の devicePixelRatio から上限の範囲で更新される", () => {
    const display = stubDisplay(1);
    const { engine, scene } = makeEngineAndScene();
    const setLevel = vi.spyOn(engine, "setHardwareScalingLevel");
    const governor = createRenderGovernor(engine, scene);
    const lastLevel = (): number | undefined => setLevel.mock.lastCall?.[0];
    const levelAt = (ratio: number): number | undefined => {
      moveToDisplay(display, ratio);
      return lastLevel();
    };
    const cap = 1 / RENDER_POLICY.normalMaxPixelRatio;

    const onPower = [lastLevel(), levelAt(2), levelAt(3), levelAt(1)];
    governor.setOnBattery(true);
    const onBattery = [levelAt(2), levelAt(1)];

    expect([onPower, onBattery]).toEqual([
      [1, cap, cap, 1],
      [1 / RENDER_POLICY.powerSavePixelRatio, 1 / RENDER_POLICY.powerSavePixelRatio],
    ]);
  });

  it("止めて時間を進めて再開すると、最初のフレームの scene.deltaTime に止めていた時間が含まれない", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { engine, scene } = makeEngineAndScene();
    new FreeCamera("camera", Vector3.Zero(), scene);
    const deltas: number[] = [];
    scene.onAfterAnimationsObservable.add(() => {
      deltas.push(scene.deltaTime);
    });
    const governor = createRenderGovernor(engine, scene);

    governor.run(() => "active");
    vi.advanceTimersByTime(RUNNING_MS);
    governor.setVisible(false);
    const framesBeforeStop = deltas.length;
    vi.advanceTimersByTime(STOPPED_MS);
    const framesWhileStopped = deltas.length - framesBeforeStop;
    governor.setVisible(true);
    vi.advanceTimersByTime(FIRST_FRAME_WAIT_MS);
    const firstResumedDelta = deltas[framesBeforeStop];

    expect([framesBeforeStop > 0, framesWhileStopped, firstResumedDelta !== undefined && firstResumedDelta < MAX_RESUMED_DELTA_MS]).toEqual([
      true,
      0,
      true,
    ]);
  });
});
