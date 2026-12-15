import { PEEK_HAND_PARTS, RIG_LAYOUT, STAGE_STATE } from "../../contract/types";
import type {
  FramingPreference,
  Json,
  PartBounds,
  Result,
  RigPartSpec,
  RigPose,
  SidePartSpec,
  StageBootFailure,
  StageHandles,
  VisemeWeights,
} from "../../contract/types";
import { loadRigAssets } from "./assets";
import type { RigAssets } from "./assets";
import { initialFace, stepFace } from "./face";
import type { FaceInput, FaceState } from "./face";
import { hitRect, resolveFraming, stageTransform } from "./framing";
import type { StageView } from "./framing";
import { deformFrontPart, frontPartAlpha } from "./front-deform";
import type { FrontFrame } from "./front-deform";
import { createRigRenderer } from "./gl";
import type { DrawItem, RigGl, RigRenderer } from "./gl";
import { createFrameGovernor, pixelRatio } from "./governor";
import { clamp } from "./math";
import { initialHairState, stepHairPhysics } from "./physics";
import type { HairState } from "./physics";
import { deformSidePart, sidePartAlpha } from "./side-deform";
import type { SideFrame } from "./side-deform";

export type StageEvent = { preventDefault(): void };

export type StageCanvas = {
  readonly clientWidth: number;
  readonly clientHeight: number;
  readonly width: number;
  readonly height: number;
  setAttribute(name: string, value: string): void;
  addEventListener(type: string, listener: (event: StageEvent) => void): void;
};

export type StageDeps = {
  readonly canvas: StageCanvas;
  getContext(): RigGl | null;
  readonly assets: {
    loadJson(path: string): Promise<Json>;
    loadImage(path: string): Promise<TexImageSource | null>;
  };
  readonly frames: {
    requestFrame(callback: (nowMs: number) => void): number;
    cancelFrame(handle: number): void;
    pageVisible(): boolean;
    onPageVisibility(listener: () => void): void;
  };
  devicePixelRatio(): number;
  onResize(listener: () => void): void;
};

type Inputs = Omit<FaceInput, "pose">;
type Simulation = { readonly face: FaceState; readonly hair: HairState; readonly timeSec: number };
type Settings = { readonly framing: FramingPreference; readonly onBattery: boolean; readonly bottomInset: number };

const MS_PER_SECOND = 1000;
const BREATH_RATE = 1.85;
const MAX_SIDE_SPEED = 0.8;
const MAX_EYE_OPEN = 1.05;
const MIN_VISIBLE_ALPHA = 0.005;
const MIN_CANVAS_PX = 2;

const REST_WEIGHTS: VisemeWeights = { viseme_aa: 0, viseme_ih: 0, viseme_ou: 0, viseme_ee: 0, viseme_oh: 0 };
const REST_INPUTS: Inputs = { weights: REST_WEIGHTS, expression: "neutral", blinkClosed: 0, pointer: [0, 0] };
const HAND_IDS: ReadonlySet<string> = new Set(PEEK_HAND_PARTS.map(({ id }) => id));

const byZIndex = <T extends { readonly zIndex: number }>(parts: readonly T[]): readonly T[] =>
  [...parts].sort((a, b) => a.zIndex - b.zIndex);

const breathOf = (timeSec: number): number => Math.sin(timeSec * BREATH_RATE) * 0.5 + 0.5;

const advance = (sim: Simulation, inputs: Inputs, pose: RigPose, dtMs: number): Simulation => {
  const dtSec = dtMs / MS_PER_SECOND;
  const timeSec = sim.timeSec + dtSec;
  const face = stepFace(sim.face, { ...inputs, pose }, dtSec, timeSec);
  const hair = stepHairPhysics(
    sim.hair,
    {
      yawVel: face.yawVel,
      rollVel: face.rollVel,
      pitchVel: face.pitchVel,
      rollDeg: face.roll,
      velX: pose.velX,
      walkPhase: pose.walkPhase,
      walkAmp: pose.walkAmp,
      tapBounce: pose.tapBounce,
    },
    dtSec,
  );
  return { face, hair, timeSec };
};

const frontItems = (
  assets: RigAssets,
  parts: readonly RigPartSpec[],
  renderer: RigRenderer,
  sim: Simulation,
  pose: RigPose,
): readonly DrawItem[] => {
  const peek = pose.peekEdge !== "none";
  const frame: FrontFrame = {
    rig: assets.front,
    face: sim.face,
    hair: sim.hair,
    timeSec: sim.timeSec,
    breath: breathOf(sim.timeSec),
    walkPhase: pose.walkPhase,
    walkAmp: pose.walkAmp,
    tapBounce: pose.tapBounce,
    peek,
  };
  return parts.flatMap((part) => {
    deformFrontPart(part, renderer.restOf(part.id), renderer.positionsOf(part.id), frame);
    const alpha = frontPartAlpha(part, frame);
    if (alpha <= MIN_VISIBLE_ALPHA) return [];
    const clipMaxY = peek && !HAND_IDS.has(part.id) ? RIG_LAYOUT.peek.clipY : null;
    return [{ partKey: part.id, alpha, shade: 1, clipKey: part.clipBy ?? null, clipMaxY }];
  });
};

const sideItems = (
  assets: RigAssets,
  parts: readonly SidePartSpec[],
  renderer: RigRenderer,
  sim: Simulation,
  inputs: Inputs,
  pose: RigPose,
): readonly DrawItem[] => {
  const frame: SideFrame = {
    timeSec: sim.timeSec,
    breath: breathOf(sim.timeSec),
    walkPhase: pose.walkPhase,
    walkAmp: pose.walkAmp,
    isRun: pose.state === "return_run",
    velAbs: clamp(Math.abs(pose.velX), 0, MAX_SIDE_SPEED),
    hair: sim.hair,
    eyeOpen: clamp(1 - inputs.blinkClosed, 0, MAX_EYE_OPEN),
    mouthOpenY: sim.face.mouth.openY,
    left: pose.view === "side_left",
  };
  return parts.flatMap((part) => {
    const alpha = sidePartAlpha(part, frame);
    if (alpha <= MIN_VISIBLE_ALPHA) return [];
    deformSidePart(part, assets.side, renderer.restOf(part.id), renderer.positionsOf(part.id), frame);
    return [{ partKey: part.id, alpha, shade: part.shade, clipKey: null, clipMaxY: null }];
  });
};

const assemble = (deps: StageDeps, gl: RigGl, assets: RigAssets, first: RigRenderer): StageHandles => {
  const frontParts = byZIndex([...assets.front.parts, ...PEEK_HAND_PARTS]);
  const sideParts = byZIndex(assets.side.parts);
  const renderer = { current: first };
  const lost = { current: false };
  const ready = { current: false };
  const sim = { current: { face: initialFace(), hair: initialHairState(), timeSec: 0 } };
  const inputs = { current: REST_INPUTS };
  const settings: { current: Settings } = { current: { framing: "auto", onBattery: false, bottomInset: 0 } };
  const lastHit: { current: PartBounds | null } = { current: null };
  const lastPose: { current: RigPose | null } = { current: null };
  const presenceVisible = { current: true };

  const fitCanvas = (): StageView => {
    const { canvas } = deps;
    const ratio = pixelRatio(deps.devicePixelRatio(), settings.current.onBattery);
    const pixelWidth = Math.max(MIN_CANVAS_PX, Math.round(canvas.clientWidth * ratio));
    const pixelHeight = Math.max(MIN_CANVAS_PX, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== pixelWidth) canvas.setAttribute("width", String(pixelWidth));
    if (canvas.height !== pixelHeight) canvas.setAttribute("height", String(pixelHeight));
    gl.viewport(0, 0, pixelWidth, pixelHeight);
    return { width: canvas.clientWidth, height: canvas.clientHeight, bottomInset: settings.current.bottomInset };
  };

  const step = (pose: RigPose, dtMs: number): readonly DrawItem[] => {
    sim.current = advance(sim.current, inputs.current, pose, dtMs);
    return pose.view === "front"
      ? frontItems(assets, frontParts, renderer.current, sim.current, pose)
      : sideItems(assets, sideParts, renderer.current, sim.current, inputs.current, pose);
  };

  const draw = (pose: RigPose, dtMs: number): void => {
    if (lost.current) return;
    lastPose.current = pose;
    const view = fitCanvas();
    const framing = resolveFraming(settings.current.framing, view.width);
    const transform = stageTransform(pose, framing, view, { front: assets.front, side: assets.side });
    lastHit.current = hitRect(pose, framing, transform);
    renderer.current.draw(pose.visible ? step(pose, dtMs) : [], transform, { width: view.width, height: view.height });
    if (ready.current) return;
    deps.canvas.setAttribute(STAGE_STATE.attribute, STAGE_STATE.ready);
    ready.current = true;
  };

  deps.canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    lost.current = true;
  });
  deps.canvas.addEventListener("webglcontextrestored", () => {
    const rebuilt = createRigRenderer(gl, assets);
    if (!rebuilt.ok) return;
    renderer.current = rebuilt.value;
    lost.current = false;
  });
  deps.onResize(() => {
    const pose = lastPose.current;
    if (pose !== null && presenceVisible.current && deps.frames.pageVisible()) draw(pose, 0);
  });

  const governor = createFrameGovernor({ ...deps.frames, draw });

  return {
    rig: {
      setMouth: (weights) => {
        inputs.current = { ...inputs.current, weights };
      },
      setExpression: (expression) => {
        inputs.current = { ...inputs.current, expression };
      },
      setBlink: (closed) => {
        inputs.current = { ...inputs.current, blinkClosed: closed };
      },
      setPointer: (x, y) => {
        inputs.current = { ...inputs.current, pointer: [clamp(x, -1, 1), clamp(y, -1, 1)] };
      },
    },
    isCharacterHit: (x, y) => {
      const rect = lastHit.current;
      return rect !== null && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
    },
    setOnBattery: (onBattery) => {
      settings.current = { ...settings.current, onBattery };
    },
    setFraming: (framing) => {
      settings.current = { ...settings.current, framing };
    },
    setBottomInset: (bottomInset) => {
      settings.current = { ...settings.current, bottomInset };
    },
    ...governor,
    setVisible: (visible) => {
      presenceVisible.current = visible;
      governor.setVisible(visible);
    },
  };
};

export const bootStage = async (deps: StageDeps): Promise<Result<StageHandles, StageBootFailure>> => {
  const gl = deps.getContext();
  if (gl === null) return { ok: false, code: "render-backend-unsupported" };
  const assets = await loadRigAssets(deps.assets);
  if (!assets.ok) return assets;
  const renderer = createRigRenderer(gl, assets.value);
  if (!renderer.ok) return renderer;
  return { ok: true, value: assemble(deps, gl, assets.value, renderer.value) };
};
