import { BEHAVIOR } from "../../contract/types";
import type { BehaviorIntent, BehaviorState, ClickOutcome, PeekEdge, RenderLoad, RigPose, RigView } from "../../contract/types";

type Direction = -1 | 1;
type ReturnReason = "click" | "intent" | "none";

export type BehaviorModel = {
  readonly state: BehaviorState;
  readonly intent: BehaviorIntent;
  readonly elapsedSec: number;
  readonly anchorX: number;
  readonly targetX: number;
  readonly scaleMul: number;
  readonly walkPhase: number;
  readonly walkAmp: number;
  readonly bodyLeanDeg: number;
  readonly headYawBias: number;
  readonly velX: number;
  readonly walkDir: Direction;
  readonly visible: boolean;
  readonly advanceCount: number;
  readonly nextExitSide: Direction;
  readonly frontWaitSec: number;
  readonly pauseSec: number;
  readonly tapRemainSec: number;
  readonly returnReason: ReturnReason;
};

type StepResult = { readonly model: BehaviorModel; readonly pose: RigPose; readonly arrivedByClick: boolean };

type ClickResult = { readonly model: BehaviorModel; readonly outcome: ClickOutcome };

const GAIT = {
  front: { xRate: 12, scaleRate: 10, ampRate: 10, leanRate: 10, yawRate: 8 },
  roam: {
    fromLeftBelowX: 0.45,
    arriveWithin: 0.012,
    phasePerSec: 10.5,
    ampRate: 9,
    scaleRate: 7,
    leanRate: 8,
    yawRate: 6,
    leanDeg: 2.8,
    yawDeg: 13,
    bounceHalfPhase: 0.5,
    bouncePx: 11,
    rest: { ampRate: 9, leanRate: 8, yawRate: 5, yawDeg: 6 },
  },
  offscreen: {
    arriveWithin: 0.015,
    phasePerSec: 13,
    walkAmp: 1.15,
    ampRate: 9,
    scaleRate: 7,
    leanDeg: 3.5,
    yawDeg: 14,
    bouncePx: 13,
  },
  peek: { tiltPeriodRate: 1.45, tiltDeg: 2.1, bobRate: 2.5, bobPx: 2.5, handsAlpha: 1 },
  returnRun: {
    startRange: { min: 0.1, max: 0.9 },
    dirWithin: 0.005,
    arriveWithin: 0.018,
    arriveScaleWithin: 0.025,
    phasePerSec: 18.5,
    sprintAmp: 1.35,
    sprintLeanDeg: 4.2,
    sprintYawDeg: 10,
    scaleRate: 8.5,
    ampRate: 14,
    leanRate: 12,
    yawRate: 10,
    bouncePx: 16,
  },
  visibleRange: { min: -0.1, max: 1.1 },
} as const;

const PEEK_EDGE_OF: Readonly<Partial<Record<BehaviorState, PeekEdge>>> = {
  peek_left: "left",
  peek_right: "right",
  peek_bottom: "bottom",
};

const PEEK_RETURN_START_X: Readonly<Partial<Record<BehaviorState, number>>> = { peek_left: 0.14, peek_right: 0.86 };

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

const approach = (from: number, to: number, rate: number, dt: number): number => from + (to - from) * (1 - Math.exp(-dt * rate));

const velocityOf = (move: number, dt: number): number => (dt > 0 ? move / dt : 0);

const directionTo = (from: number, to: number): Direction => (to >= from ? 1 : -1);

const opposite = (direction: Direction): Direction => (direction === 1 ? -1 : 1);

const viewOf = (direction: Direction): RigView => (direction === 1 ? "side_right" : "side_left");

const tapBounceOf = (model: BehaviorModel): number =>
  model.tapRemainSec > 0 ? Math.sin((1 - model.tapRemainSec / BEHAVIOR.tapHop.durationSec) * Math.PI) : 0;

export const initialBehavior = (): BehaviorModel => ({
  state: "front",
  intent: "attentive",
  elapsedSec: 0,
  anchorX: BEHAVIOR.frontAnchorX,
  targetX: BEHAVIOR.frontAnchorX,
  scaleMul: 1,
  walkPhase: 0,
  walkAmp: 0,
  bodyLeanDeg: 0,
  headYawBias: 0,
  velX: 0,
  walkDir: 1,
  visible: true,
  advanceCount: 0,
  nextExitSide: 1,
  frontWaitSec: BEHAVIOR.frontHoldSec,
  pauseSec: 0,
  tapRemainSec: 0,
  returnReason: "none",
});

const enter = (model: BehaviorModel, state: BehaviorState): BehaviorModel => ({
  ...model,
  state,
  elapsedSec: 0,
  visible: true,
  pauseSec: 0,
  returnReason: "none",
});

const restingAnchorOf = (model: BehaviorModel): number =>
  model.visible && model.anchorX > GAIT.visibleRange.min && model.anchorX < GAIT.visibleRange.max
    ? model.anchorX
    : BEHAVIOR.frontAnchorX;

const enterRoam = (model: BehaviorModel): BehaviorModel => {
  const anchorX = restingAnchorOf(model);
  const targets = BEHAVIOR.roam.firstTargets;
  const targetX = anchorX < GAIT.roam.fromLeftBelowX ? targets.fromLeft : targets.fromRight;
  return { ...enter(model, "roam_walk"), anchorX, targetX, walkDir: directionTo(anchorX, targetX) };
};

const enterOffscreen = (model: BehaviorModel): BehaviorModel => {
  const side = model.nextExitSide;
  return {
    ...enter(model, "offscreen"),
    anchorX: restingAnchorOf(model),
    targetX: side < 0 ? BEHAVIOR.offscreen.leftEdgeX : BEHAVIOR.offscreen.rightEdgeX,
    walkDir: side,
    nextExitSide: opposite(side),
  };
};

const returnStartOf = (model: BehaviorModel): number =>
  model.visible
    ? clamp(PEEK_RETURN_START_X[model.state] ?? model.anchorX, GAIT.returnRun.startRange.min, GAIT.returnRun.startRange.max)
    : BEHAVIOR.frontAnchorX;

const enterReturn = (model: BehaviorModel, reason: ReturnReason): BehaviorModel => {
  const anchorX = returnStartOf(model);
  return {
    ...enter(model, "return_run"),
    anchorX,
    targetX: BEHAVIOR.frontAnchorX,
    walkDir: directionTo(anchorX, BEHAVIOR.frontAnchorX),
    returnReason: reason,
  };
};

const peekAfterOffscreen = (advanceCount: number, exitSide: Direction): BehaviorState => {
  const exitPeek = exitSide < 0 ? "peek_left" : "peek_right";
  return advanceCount % BEHAVIOR.offscreenEvery === 0 ? "peek_bottom" : exitPeek;
};

const waitInFront = (model: BehaviorModel, dt: number): BehaviorModel => {
  const frontWaitSec = model.frontWaitSec - dt;
  return frontWaitSec > 0
    ? { ...model, frontWaitSec }
    : enterRoam({ ...model, frontWaitSec: BEHAVIOR.frontHoldSec });
};

const advanceFront = (model: BehaviorModel, dt: number): BehaviorModel => {
  const anchorX = approach(model.anchorX, BEHAVIOR.frontAnchorX, GAIT.front.xRate, dt);
  const eased = {
    ...model,
    anchorX,
    scaleMul: approach(model.scaleMul, 1, GAIT.front.scaleRate, dt),
    walkAmp: approach(model.walkAmp, 0, GAIT.front.ampRate, dt),
    bodyLeanDeg: approach(model.bodyLeanDeg, 0, GAIT.front.leanRate, dt),
    headYawBias: approach(model.headYawBias, 0, GAIT.front.yawRate, dt),
    velX: velocityOf(anchorX - model.anchorX, dt),
  };
  return model.intent === "autonomous" ? waitInFront(eased, dt) : eased;
};

const restRoam = (model: BehaviorModel, dt: number): BehaviorModel => {
  const pauseSec = model.pauseSec - dt;
  const rest = GAIT.roam.rest;
  const eased = {
    ...model,
    pauseSec,
    walkAmp: approach(model.walkAmp, 0, rest.ampRate, dt),
    bodyLeanDeg: approach(model.bodyLeanDeg, 0, rest.leanRate, dt),
    headYawBias: approach(model.headYawBias, model.walkDir * rest.yawDeg, rest.yawRate, dt),
    velX: 0,
  };
  const targets = BEHAVIOR.roam.nextTargets;
  const targetX = model.anchorX > BEHAVIOR.frontAnchorX ? targets.fromRight : targets.fromLeft;
  return pauseSec > 0 ? eased : { ...eased, pauseSec: 0, targetX, walkDir: directionTo(model.anchorX, targetX) };
};

const walkRoam = (model: BehaviorModel, dt: number): BehaviorModel => {
  const dist = Math.abs(model.targetX - model.anchorX);
  const walking = dist >= GAIT.roam.arriveWithin;
  const move = walking ? model.walkDir * Math.min(dist, dt * BEHAVIOR.roam.speedPerSec) : 0;
  const walkAmp = approach(model.walkAmp, walking ? 1 : 0, GAIT.roam.ampRate, dt);
  return {
    ...model,
    anchorX: model.anchorX + move,
    scaleMul: approach(model.scaleMul, BEHAVIOR.roam.scaleMul, GAIT.roam.scaleRate, dt),
    walkPhase: model.walkPhase + dt * GAIT.roam.phasePerSec,
    walkAmp,
    bodyLeanDeg: approach(model.bodyLeanDeg, model.walkDir * GAIT.roam.leanDeg * walkAmp, GAIT.roam.leanRate, dt),
    headYawBias: approach(model.headYawBias, model.walkDir * GAIT.roam.yawDeg * walkAmp, GAIT.roam.yawRate, dt),
    velX: velocityOf(move, dt),
    pauseSec: walking ? 0 : BEHAVIOR.roam.pauseSec,
  };
};

const leaveRoam = (model: BehaviorModel): BehaviorModel => {
  const advanceCount = model.advanceCount + 1;
  const counted = { ...model, advanceCount };
  return advanceCount % BEHAVIOR.offscreenEvery === 0 ? enterOffscreen(counted) : enter(counted, "peek_bottom");
};

const advanceRoam = (model: BehaviorModel, dt: number): BehaviorModel => {
  const resumed = model.pauseSec > 0 ? restRoam(model, dt) : model;
  const walked = resumed.pauseSec > 0 ? resumed : walkRoam(resumed, dt);
  return model.intent === "autonomous" && walked.elapsedSec >= BEHAVIOR.roam.durationSec ? leaveRoam(walked) : walked;
};

const leaveOffscreen = (model: BehaviorModel): BehaviorModel => {
  const advanceCount = model.advanceCount + 1;
  return enter({ ...model, advanceCount }, peekAfterOffscreen(advanceCount, model.walkDir));
};

const advanceOffscreen = (model: BehaviorModel, dt: number): BehaviorModel => {
  const dist = Math.abs(model.targetX - model.anchorX);
  const atEdge = dist < GAIT.offscreen.arriveWithin;
  const move = atEdge ? 0 : model.walkDir * Math.min(dist, dt * BEHAVIOR.offscreen.speedPerSec);
  const walkAmp = atEdge ? 0 : approach(model.walkAmp, GAIT.offscreen.walkAmp, GAIT.offscreen.ampRate, dt);
  const walked = {
    ...model,
    anchorX: model.anchorX + move,
    visible: model.visible && !atEdge,
    scaleMul: approach(model.scaleMul, BEHAVIOR.roam.scaleMul, GAIT.offscreen.scaleRate, dt),
    walkPhase: model.walkPhase + dt * GAIT.offscreen.phasePerSec,
    walkAmp,
    bodyLeanDeg: model.walkDir * GAIT.offscreen.leanDeg * walkAmp,
    headYawBias: model.walkDir * GAIT.offscreen.yawDeg * walkAmp,
    velX: velocityOf(move, dt),
  };
  return model.intent === "autonomous" && walked.elapsedSec >= BEHAVIOR.offscreen.durationSec ? leaveOffscreen(walked) : walked;
};

const advancePeek = (model: BehaviorModel): BehaviorModel =>
  model.intent === "autonomous" && model.elapsedSec >= BEHAVIOR.peek.durationSec ? enterRoam(model) : model;

const hasArrived = (model: BehaviorModel, dist: number): boolean =>
  (dist < GAIT.returnRun.arriveWithin && Math.abs(model.scaleMul - 1) < GAIT.returnRun.arriveScaleWithin) ||
  (model.elapsedSec >= BEHAVIOR.returnRun.minSec && dist < BEHAVIOR.returnRun.arriveWithin);

const advanceReturn = (model: BehaviorModel, dt: number): BehaviorModel => {
  const dist = Math.abs(BEHAVIOR.frontAnchorX - model.anchorX);
  const sprinting = dist > BEHAVIOR.returnRun.arriveWithin;
  const move = model.walkDir * Math.min(dist, dt * BEHAVIOR.returnRun.speedPerSec);
  const run = GAIT.returnRun;
  const moved = {
    ...model,
    anchorX: model.anchorX + move,
    scaleMul: approach(model.scaleMul, 1, run.scaleRate, dt),
    walkPhase: model.walkPhase + dt * run.phasePerSec,
    walkAmp: sprinting ? run.sprintAmp : approach(model.walkAmp, 0, run.ampRate, dt),
    bodyLeanDeg: sprinting ? model.walkDir * run.sprintLeanDeg : approach(model.bodyLeanDeg, 0, run.leanRate, dt),
    headYawBias: sprinting ? model.walkDir * run.sprintYawDeg : approach(model.headYawBias, 0, run.yawRate, dt),
    velX: velocityOf(move, dt),
  };
  return hasArrived(model, dist) ? enter(moved, "front") : moved;
};

const advance = (model: BehaviorModel, dt: number): BehaviorModel => {
  const timed = { ...model, elapsedSec: model.elapsedSec + dt, tapRemainSec: Math.max(0, model.tapRemainSec - dt) };
  switch (timed.state) {
    case "front":
      return advanceFront(timed, dt);
    case "roam_walk":
      return advanceRoam(timed, dt);
    case "offscreen":
      return advanceOffscreen(timed, dt);
    case "return_run":
      return advanceReturn(timed, dt);
    case "peek_left":
    case "peek_right":
    case "peek_bottom":
      return advancePeek(timed);
  }
};

const walkingPoseOf = (model: BehaviorModel, bouncePx: number): RigPose => ({
  state: model.state,
  view: viewOf(model.walkDir),
  visible: model.visible,
  anchorXRatio: model.anchorX,
  offsetYPx: -Math.abs(Math.sin(model.walkPhase * GAIT.roam.bounceHalfPhase)) * bouncePx * model.walkAmp,
  scaleMul: model.scaleMul,
  walkPhase: model.walkPhase,
  walkAmp: model.walkAmp,
  bodyLeanDeg: model.bodyLeanDeg,
  headYawBias: model.headYawBias,
  velX: model.velX,
  peekEdge: "none",
  peekSlidePx: 0,
  peekTiltRad: 0,
  handsAlpha: 0,
  tapBounce: 0,
});

const frontPoseOf = (model: BehaviorModel): RigPose => {
  const tapBounce = tapBounceOf(model);
  return {
    ...walkingPoseOf(model, 0),
    view: "front",
    offsetYPx: -tapBounce * BEHAVIOR.tapHop.liftPx,
    tapBounce,
  };
};

const peekPoseOf = (model: BehaviorModel): RigPose => {
  const slide = 1 - (1 - clamp(model.elapsedSec / BEHAVIOR.peek.slideInSec, 0, 1)) ** 3;
  return {
    state: model.state,
    view: "front",
    visible: true,
    anchorXRatio: BEHAVIOR.frontAnchorX,
    offsetYPx: Math.sin(model.elapsedSec * GAIT.peek.bobRate) * GAIT.peek.bobPx * slide,
    scaleMul: 1,
    walkPhase: 0,
    walkAmp: 0,
    bodyLeanDeg: 0,
    headYawBias: 0,
    velX: 0,
    peekEdge: PEEK_EDGE_OF[model.state] ?? "none",
    peekSlidePx: (1 - slide) * BEHAVIOR.peek.slideFromPx,
    peekTiltRad: (Math.sin(model.elapsedSec * GAIT.peek.tiltPeriodRate) * GAIT.peek.tiltDeg * slide * Math.PI) / 180,
    handsAlpha: GAIT.peek.handsAlpha,
    tapBounce: 0,
  };
};

const poseOf = (model: BehaviorModel): RigPose => {
  switch (model.state) {
    case "front":
      return frontPoseOf(model);
    case "roam_walk":
      return walkingPoseOf(model, GAIT.roam.bouncePx);
    case "offscreen":
      return walkingPoseOf(model, GAIT.offscreen.bouncePx);
    case "return_run":
      return walkingPoseOf(model, GAIT.returnRun.bouncePx);
    case "peek_left":
    case "peek_right":
    case "peek_bottom":
      return peekPoseOf(model);
  }
};

export const stepBehavior = (model: BehaviorModel, dtSec: number): StepResult => {
  const next = advance(model, clamp(dtSec, 0, BEHAVIOR.maxStepSec));
  const arrived = model.state === "return_run" && next.state === "front";
  return { model: next, pose: poseOf(next), arrivedByClick: arrived && model.returnReason === "click" };
};

export const clickBehavior = (model: BehaviorModel, hit: boolean): ClickResult => {
  switch (model.state) {
    case "front":
      return hit
        ? { model: { ...model, tapRemainSec: BEHAVIOR.tapHop.durationSec }, outcome: "tap" }
        : { model, outcome: "ignored" };
    case "roam_walk":
    case "peek_left":
    case "peek_right":
    case "peek_bottom":
      return { model: enterReturn(model, "click"), outcome: "return" };
    case "offscreen":
    case "return_run":
      return { model, outcome: "ignored" };
  }
};

const attend = (model: BehaviorModel): BehaviorModel =>
  model.state === "front" || model.state === "return_run" ? model : enterReturn(model, "intent");

const withIntent = (model: BehaviorModel, intent: BehaviorIntent): BehaviorModel =>
  intent === "autonomous"
    ? { ...model, intent, frontWaitSec: BEHAVIOR.autoFirstDelaySec }
    : attend({ ...model, intent });

export const applyBehaviorIntent = (model: BehaviorModel, intent: BehaviorIntent): BehaviorModel =>
  model.intent === intent ? model : withIntent(model, intent);

export const renderLoadOf = (model: BehaviorModel, speaking: boolean): RenderLoad =>
  model.state === "front" && model.tapRemainSec <= 0 && !speaking ? "idle" : "active";
