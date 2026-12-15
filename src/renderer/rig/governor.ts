import { RENDER_POLICY } from "../../contract/types";
import type { RenderLoad, RigPose, StageFrame } from "../../contract/types";

export type FrameGovernorPorts = {
  requestFrame(callback: (nowMs: number) => void): number;
  cancelFrame(handle: number): void;
  pageVisible(): boolean;
  onPageVisibility(listener: () => void): void;
  draw(pose: RigPose, dtMs: number): void;
};

export type FrameGovernor = {
  setVisible(visible: boolean): void;
  run(frame: (dtMs: number) => StageFrame): void;
};

const MS_PER_SECOND = 1000;

const FPS_BY_LOAD: Readonly<Record<RenderLoad, number>> = {
  idle: RENDER_POLICY.idleFps,
  active: RENDER_POLICY.activeFps,
};

export const shouldRender = (nowMs: number, lastRenderMs: number, load: RenderLoad): boolean =>
  nowMs - lastRenderMs >= MS_PER_SECOND / FPS_BY_LOAD[load];

export const pixelRatio = (devicePixelRatio: number, onBattery: boolean): number =>
  onBattery ? RENDER_POLICY.powerSavePixelRatio : Math.min(devicePixelRatio, RENDER_POLICY.normalMaxPixelRatio);

export const createFrameGovernor = (ports: FrameGovernorPorts): FrameGovernor => {
  const frameRef: { current: ((dtMs: number) => StageFrame) | null } = { current: null };
  const presenceVisible = { current: true };
  const reservation: { current: number | null } = { current: null };
  const lastTickMs: { current: number | null } = { current: null };
  const lastRenderMs = { current: Number.NEGATIVE_INFINITY };

  const wanted = (): boolean => frameRef.current !== null && presenceVisible.current && ports.pageVisible();

  const tick = (nowMs: number): void => {
    reservation.current = null;
    const frame = frameRef.current;
    if (frame === null || !wanted()) return;
    const dtMs = lastTickMs.current === null ? 0 : nowMs - lastTickMs.current;
    lastTickMs.current = nowMs;
    const { load, pose } = frame(dtMs);
    if (shouldRender(nowMs, lastRenderMs.current, load)) {
      ports.draw(pose, Number.isFinite(lastRenderMs.current) ? nowMs - lastRenderMs.current : 0);
      lastRenderMs.current = nowMs;
    }
    if (wanted() && reservation.current === null) reservation.current = ports.requestFrame(tick);
  };

  const start = (): void => {
    lastTickMs.current = null;
    lastRenderMs.current = Number.NEGATIVE_INFINITY;
    reservation.current = ports.requestFrame(tick);
  };

  const stop = (): void => {
    if (reservation.current !== null) ports.cancelFrame(reservation.current);
    reservation.current = null;
  };

  const sync = (): void => {
    const want = wanted();
    if (want && reservation.current === null) start();
    if (!want && reservation.current !== null) stop();
  };

  ports.onPageVisibility(sync);

  return {
    setVisible: (visible) => {
      presenceVisible.current = visible;
      sync();
    },
    run: (frame) => {
      frameRef.current = frame;
      sync();
    },
  };
};
