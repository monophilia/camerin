import { STAGE_STATE } from "../../contract/types";
import type {
  FramingPreference,
  FrontPart,
  ModelRef,
  PartBounds,
  Result,
  RigPose,
  SidePart,
  StageBootFailure,
  StageFailure,
  StageHandles,
  StageModelSource,
  VisemeWeights,
} from "../../contract/types";
import { loadRigModel } from "./assets";
import type { AssetPorts, RigAssets } from "./assets";
import { initialFace, stepFace } from "./face";
import type { FaceInput, FaceState } from "./face";
import { hitRect, resolveFraming, stageTransform } from "./framing";
import type { StageView } from "./framing";
import { deformFrontPart, frontPartAlpha } from "./front-deform";
import type { FrontFrame } from "./front-deform";
import { createRigRenderer, frontKey, sideKey } from "./gl";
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
  readonly assets: AssetPorts;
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
type Current = {
  readonly ref: ModelRef;
  readonly assets: RigAssets;
  readonly frontParts: readonly FrontPart[];
  readonly sideParts: readonly SidePart[];
  readonly renderer: RigRenderer | null;
};

const MS_PER_SECOND = 1000;
const BREATH_RATE = 1.85;
const MAX_SIDE_SPEED = 0.8;
const MAX_EYE_OPEN = 1.05;
const MIN_VISIBLE_ALPHA = 0.005;
const MIN_CANVAS_PX = 2;

const REST_WEIGHTS: VisemeWeights = { viseme_aa: 0, viseme_ih: 0, viseme_ou: 0, viseme_ee: 0, viseme_oh: 0 };
const REST_INPUTS: Inputs = { weights: REST_WEIGHTS, expression: "neutral", blinkClosed: 0, pointer: [0, 0] };
const NO_RENDERER = { ok: true, value: null } as const;
const SUPERSEDED = { ok: false, code: "asset-load-failed" } as const;

const byZIndex = <T extends { readonly zIndex: number }>(parts: readonly T[]): readonly T[] =>
  [...parts].sort((a, b) => a.zIndex - b.zIndex);

const currentOf = (ref: ModelRef, assets: RigAssets, renderer: RigRenderer | null): Current => ({
  ref,
  assets,
  frontParts: byZIndex(assets.model.front.parts),
  sideParts: byZIndex(assets.model.side.parts),
  renderer,
});

const modelLabel = ({ source, id }: ModelRef): string => `${source}:${id}`;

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
  { assets, frontParts }: Current,
  renderer: RigRenderer,
  sim: Simulation,
  pose: RigPose,
): readonly DrawItem[] => {
  const { model } = assets;
  const peek = pose.peekEdge !== "none";
  const frame: FrontFrame = {
    rig: model.front,
    face: sim.face,
    hair: sim.hair,
    timeSec: sim.timeSec,
    breath: breathOf(sim.timeSec),
    walkPhase: pose.walkPhase,
    walkAmp: pose.walkAmp,
    tapBounce: pose.tapBounce,
    peek,
  };
  return frontParts.flatMap((part) => {
    if (!part.visible) return [];
    const partKey = frontKey(part.id);
    deformFrontPart(part, renderer.restOf(partKey), renderer.positionsOf(partKey), frame);
    const alpha = frontPartAlpha(part, frame);
    if (alpha <= MIN_VISIBLE_ALPHA) return [];
    const clipMaxY = peek && part.peek === "clip" ? model.layout.peek.clipY : null;
    const clipKey = part.clipBy === null ? null : frontKey(part.clipBy);
    return [{ partKey, alpha, shade: 1, clipKey, clipMaxY }];
  });
};

const sideItems = (
  { assets, sideParts }: Current,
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
  return sideParts.flatMap((part) => {
    const alpha = sidePartAlpha(part, frame);
    if (alpha <= MIN_VISIBLE_ALPHA) return [];
    const partKey = sideKey(part.id);
    deformSidePart(part, assets.model.side, renderer.restOf(partKey), renderer.positionsOf(partKey), frame);
    return [{ partKey, alpha, shade: part.shade, clipKey: null, clipMaxY: null }];
  });
};

const assemble = (deps: StageDeps, gl: RigGl, first: Current): StageHandles => {
  const current = { current: first };
  const ticket = { current: 0 };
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

  const step = (shown: Current, renderer: RigRenderer, pose: RigPose, dtMs: number): readonly DrawItem[] => {
    sim.current = advance(sim.current, inputs.current, pose, dtMs);
    return pose.view === "front"
      ? frontItems(shown, renderer, sim.current, pose)
      : sideItems(shown, renderer, sim.current, inputs.current, pose);
  };

  const draw = (pose: RigPose, dtMs: number): void => {
    const shown = current.current;
    const { renderer } = shown;
    if (lost.current || renderer === null) return;
    lastPose.current = pose;
    const view = fitCanvas();
    const framing = resolveFraming(settings.current.framing, view.width);
    const { model } = shown.assets;
    const transform = stageTransform(pose, framing, view, model);
    lastHit.current = hitRect(pose, framing, transform, model.layout);
    renderer.draw(pose.visible ? step(shown, renderer, pose, dtMs) : [], transform, { width: view.width, height: view.height });
    if (ready.current) return;
    deps.canvas.setAttribute(STAGE_STATE.attribute, STAGE_STATE.ready);
    ready.current = true;
  };

  const loadModel = async ({ ref, rootUrl }: StageModelSource): Promise<Result<true, StageFailure>> => {
    ticket.current += 1;
    const mine = ticket.current;
    const loaded = await loadRigModel(deps.assets, rootUrl);
    if (!loaded.ok) return loaded;
    if (mine !== ticket.current) return SUPERSEDED;
    const created = lost.current ? NO_RENDERER : createRigRenderer(gl, loaded.value);
    if (!created.ok) return created;
    const previous = current.current.renderer;
    current.current = currentOf(ref, loaded.value, created.value);
    previous?.dispose();
    deps.canvas.setAttribute(STAGE_STATE.modelAttribute, modelLabel(ref));
    return { ok: true, value: true };
  };

  deps.canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    lost.current = true;
    current.current.renderer?.dispose();
    current.current = { ...current.current, renderer: null };
  });
  deps.canvas.addEventListener("webglcontextrestored", () => {
    const rebuilt = createRigRenderer(gl, current.current.assets);
    if (!rebuilt.ok) return;
    current.current = { ...current.current, renderer: rebuilt.value };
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
    loadModel,
  };
};

export const bootStage = async (deps: StageDeps, model: StageModelSource): Promise<Result<StageHandles, StageBootFailure>> => {
  const gl = deps.getContext();
  if (gl === null) return { ok: false, code: "render-backend-unsupported" };
  const assets = await loadRigModel(deps.assets, model.rootUrl);
  if (!assets.ok) return assets;
  const renderer = createRigRenderer(gl, assets.value);
  if (!renderer.ok) return renderer;
  deps.canvas.setAttribute(STAGE_STATE.modelAttribute, modelLabel(model.ref));
  return { ok: true, value: assemble(deps, gl, currentOf(model.ref, assets.value, renderer.value)) };
};
