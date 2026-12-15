import type { Framing, HAIR_PHYSICS, RigPose } from "../../../src/contract/types";

type SpringId = keyof typeof HAIR_PHYSICS.springs;

export type GoldenSpring = { readonly pos: number; readonly vel: number };
export type GoldenHair = Readonly<Record<SpringId, GoldenSpring>>;

export type GoldenFace = {
  readonly mouth: { readonly openY: number; readonly form: number; readonly pout: number };
  readonly eyeROpen: number;
  readonly eyeLOpen: number;
  readonly happy: number;
  readonly wink: number;
  readonly pout: number;
  readonly starAlpha: number;
  readonly smile: number;
  readonly follow: readonly [number, number];
  readonly eyeX: number;
  readonly eyeY: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
  readonly yawVel: number;
  readonly rollVel: number;
  readonly pitchVel: number;
  readonly headBobY: number;
  readonly headTracked: boolean;
};

export type GoldenFrontFrame = {
  readonly name: string;
  readonly face: GoldenFace;
  readonly hair: GoldenHair;
  readonly timeSec: number;
  readonly breath: number;
  readonly walkPhase: number;
  readonly walkAmp: number;
  readonly tapBounce: number;
  readonly peek: boolean;
};

export type GoldenSideFrame = {
  readonly name: string;
  readonly timeSec: number;
  readonly breath: number;
  readonly walkPhase: number;
  readonly walkAmp: number;
  readonly isRun: boolean;
  readonly velAbs: number;
  readonly hair: GoldenHair;
  readonly eyeOpen: number;
  readonly mouthOpenY: number;
  readonly left: boolean;
};

export type GoldenView = { readonly width: number; readonly height: number; readonly bottomInset: number };
export type GoldenFramingCase = { readonly name: string; readonly pose: RigPose; readonly framing: Framing; readonly view: GoldenView };

const spring = (pos: number, vel = 0): GoldenSpring => ({ pos, vel });

const REST_HAIR: GoldenHair = {
  cloth: spring(0),
  ribbon: spring(0),
  bangsC: spring(0),
  bangsSide: spring(0),
  sideInner: spring(0),
  sideOuter: spring(0),
  backMid: spring(0),
  backTip: spring(0),
  sideHair: spring(0),
  sideSkirt: spring(0),
};

const SWUNG_HAIR: GoldenHair = {
  cloth: spring(0.62, 0.3),
  ribbon: spring(-0.74, -0.2),
  bangsC: spring(1.3, 0.1),
  bangsSide: spring(-1.25, 0.4),
  sideInner: spring(0.9, -0.1),
  sideOuter: spring(-1.1, 0.2),
  backMid: spring(0.8, 0.5),
  backTip: spring(-0.95, 0.1),
  sideHair: spring(0.7, 0.2),
  sideSkirt: spring(-0.55, 0.1),
};

const MIRRORED_HAIR: GoldenHair = {
  ...SWUNG_HAIR,
  bangsSide: spring(0.6),
  sideInner: spring(-1.2),
  sideOuter: spring(1.35),
};

const REST_FACE: GoldenFace = {
  mouth: { openY: 0, form: 0, pout: 0 },
  eyeROpen: 1,
  eyeLOpen: 1,
  happy: 0,
  wink: 0,
  pout: 0,
  starAlpha: 0,
  smile: 0,
  follow: [0, 0],
  eyeX: 0,
  eyeY: 0,
  yaw: 0,
  pitch: 0,
  roll: 0,
  yawVel: 0,
  rollVel: 0,
  pitchVel: 0,
  headBobY: 0,
  headTracked: true,
};

const frontFrame = (name: string, face: Partial<GoldenFace>, rest: Partial<Omit<GoldenFrontFrame, "name" | "face">> = {}): GoldenFrontFrame => ({
  name,
  face: { ...REST_FACE, ...face },
  hair: REST_HAIR,
  timeSec: 0,
  breath: 0,
  walkPhase: 0,
  walkAmp: 0,
  tapBounce: 0,
  peek: false,
  ...rest,
});

export const FRONT_FRAMES: readonly GoldenFrontFrame[] = [
  frontFrame("rest", {}),
  frontFrame("head-turned", { yaw: 14, pitch: -6, roll: 3.5, eyeX: 0.7, eyeY: -0.4, headBobY: 0.3 }),
  frontFrame("blink", { eyeROpen: 0, eyeLOpen: 0 }),
  frontFrame("half-blink", { eyeROpen: 0.2, eyeLOpen: 0.25 }),
  frontFrame("speak-aa", { mouth: { openY: 0.85, form: 0.6, pout: 0.05 }, headBobY: 0.9 }),
  frontFrame("speak-ou-pout", { mouth: { openY: 0.3, form: 0.1, pout: 0.8 } }),
  frontFrame("smile-wink-starry", { happy: 0.6, wink: 1, smile: 1.05, starAlpha: 0.9, eyeROpen: 0.45, eyeLOpen: 0.05 }),
  frontFrame("pout-expression", { pout: 1 }),
  frontFrame("hair-swung", { yaw: -9 }, { hair: SWUNG_HAIR }),
  frontFrame("hair-mirrored", { roll: -4 }, { hair: MIRRORED_HAIR }),
  frontFrame("walk", { yaw: 4 }, { hair: SWUNG_HAIR, timeSec: 2.1, breath: 0.7, walkPhase: 1.3, walkAmp: 1, tapBounce: 0.4 }),
  frontFrame("peek", { yaw: 6, pitch: 3 }, { peek: true, timeSec: 1.7, breath: 0.4 }),
];

const sideFrame = (name: string, rest: Partial<Omit<GoldenSideFrame, "name">>): GoldenSideFrame => ({
  name,
  timeSec: 0,
  breath: 0,
  walkPhase: 0,
  walkAmp: 0,
  isRun: false,
  velAbs: 0,
  hair: REST_HAIR,
  eyeOpen: 1,
  mouthOpenY: 0,
  left: false,
  ...rest,
});

export const SIDE_FRAMES: readonly GoldenSideFrame[] = [
  sideFrame("rest-right", {}),
  sideFrame("rest-left", { left: true }),
  sideFrame("walk", { timeSec: 1.4, breath: 0.6, walkPhase: 2.2, walkAmp: 1, velAbs: 0.3, hair: SWUNG_HAIR }),
  sideFrame("run-left", { timeSec: 3.3, breath: 0.2, walkPhase: 4.1, walkAmp: 1.3, isRun: true, velAbs: 0.8, hair: SWUNG_HAIR, left: true }),
  sideFrame("blink-speak", { eyeOpen: 0.1, mouthOpenY: 0.7, timeSec: 0.9 }),
];

const pose = (rest: Partial<RigPose>): RigPose => ({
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
  ...rest,
});

const WIDE: GoldenView = { width: 1280, height: 800, bottomInset: 0 };
const NARROW: GoldenView = { width: 600, height: 900, bottomInset: 120 };

export const FRAMING_CASES: readonly GoldenFramingCase[] = [
  { name: "front-waist-wide", pose: pose({}), framing: "waist", view: WIDE },
  { name: "front-chest-narrow", pose: pose({ anchorXRatio: 0.4, scaleMul: 1.1, offsetYPx: 6, bodyLeanDeg: 4 }), framing: "chest", view: NARROW },
  { name: "peek-bottom", pose: pose({ state: "peek_bottom", peekEdge: "bottom", peekSlidePx: 12, peekTiltRad: 0.05 }), framing: "waist", view: NARROW },
  { name: "peek-left", pose: pose({ state: "peek_left", peekEdge: "left", peekSlidePx: 8, peekTiltRad: -0.04, offsetYPx: -10 }), framing: "waist", view: WIDE },
  { name: "peek-right", pose: pose({ state: "peek_right", peekEdge: "right", peekSlidePx: 4 }), framing: "chest", view: WIDE },
  { name: "side-right-waist", pose: pose({ view: "side_right", state: "roam_walk", anchorXRatio: 0.3 }), framing: "waist", view: WIDE },
  { name: "side-left-chest-inset", pose: pose({ view: "side_left", state: "return_run", anchorXRatio: 0.7, scaleMul: 0.9 }), framing: "chest", view: NARROW },
];
