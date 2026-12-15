import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import type { Scene } from "@babylonjs/core/scene";
import { RENDER_POLICY } from "../../contract/types";
import type { RenderLoad, SceneHandles } from "../../contract/types";

type Frame = (dtMs: number) => RenderLoad;

const MS_PER_SECOND = 1000;

const FPS_BY_LOAD: Readonly<Record<RenderLoad, number>> = {
  idle: RENDER_POLICY.idleFps,
  active: RENDER_POLICY.activeFps,
};

export const shouldRender = (nowMs: number, lastRenderMs: number, load: RenderLoad): boolean =>
  nowMs - lastRenderMs >= MS_PER_SECOND / FPS_BY_LOAD[load];

export const pixelRatio = (devicePixelRatio: number, onBattery: boolean): number =>
  onBattery ? RENDER_POLICY.powerSavePixelRatio : Math.min(devicePixelRatio, RENDER_POLICY.normalMaxPixelRatio);

const hasDocument = (): boolean => typeof document !== "undefined";

const hasWindow = (): boolean => typeof window !== "undefined";

const isPageVisible = (): boolean => !hasDocument() || document.visibilityState !== "hidden";

const deviceRatio = (): number => (typeof devicePixelRatio === "number" ? devicePixelRatio : 1);

export const createRenderGovernor = (
  engine: AbstractEngine,
  scene: Scene,
): Pick<SceneHandles, "setVisible" | "setOnBattery" | "run"> => {
  const frameRef: { current: Frame | null } = { current: null };
  const presenceVisible = { current: true };
  const pageVisible = { current: isPageVisible() };
  const onBattery = { current: false };
  const looping = { current: false };
  const lastTickMs = { current: 0 };
  const lastRenderMs = { current: Number.NEGATIVE_INFINITY };

  const tick = (): void => {
    const frame = frameRef.current;
    if (frame === null) return;
    const nowMs = performance.now();
    const dtMs = nowMs - lastTickMs.current;
    lastTickMs.current = nowMs;
    const load = frame(dtMs);
    if (!shouldRender(nowMs, lastRenderMs.current, load)) return;
    lastRenderMs.current = nowMs;
    scene.render();
  };

  const applyScaling = (): void => {
    engine.setHardwareScalingLevel(1 / pixelRatio(deviceRatio(), onBattery.current));
  };

  const start = (): void => {
    scene.resetLastAnimationTimeFrame();
    lastTickMs.current = performance.now();
    lastRenderMs.current = Number.NEGATIVE_INFINITY;
    engine.runRenderLoop(tick);
    looping.current = true;
  };

  const stop = (): void => {
    engine.stopRenderLoop(tick);
    looping.current = false;
  };

  const sync = (): void => {
    const wanted = frameRef.current !== null && presenceVisible.current && pageVisible.current;
    if (wanted && !looping.current) start();
    if (!wanted && looping.current) stop();
  };

  if (hasDocument()) {
    document.addEventListener("visibilitychange", () => {
      pageVisible.current = isPageVisible();
      sync();
    });
  }
  if (hasWindow()) window.addEventListener("resize", applyScaling);
  applyScaling();

  return {
    setVisible: (visible) => {
      presenceVisible.current = visible;
      sync();
    },
    setOnBattery: (value) => {
      onBattery.current = value;
      applyScaling();
    },
    run: (frame) => {
      frameRef.current = frame;
      sync();
    },
  };
};
