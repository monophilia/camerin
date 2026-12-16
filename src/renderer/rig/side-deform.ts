import type { SideBendSpec, SidePart, SidePartRole, SideRig } from "../../contract/types";
import {
  CLOSED_MOUTH_MAX_OPEN_Y,
  MOUTH_ALPHA_FULL_OPEN_Y,
  clamp,
  gridVertices,
  rotateAround,
  smoothstep,
} from "./math";
import type { GridVertex, Point } from "./math";
import type { HairState } from "./physics";

export type SideFrame = {
  readonly timeSec: number;
  readonly breath: number;
  readonly walkPhase: number;
  readonly walkAmp: number;
  readonly isRun: boolean;
  readonly velAbs: number;
  readonly hair: HairState;
  readonly eyeOpen: number;
  readonly mouthOpenY: number;
  readonly left: boolean;
};

type Placer = (vertex: GridVertex) => Point;

type SideMotion = {
  readonly amp: number;
  readonly hipNear: number;
  readonly hipFar: number;
  readonly kneeNear: number;
  readonly kneeFar: number;
  readonly armNear: number;
  readonly armFar: number;
  readonly leanRad: number;
  readonly breathLiftY: number;
  readonly walkBobY: number;
  readonly headBobRad: number;
  readonly upperShoulder: Point;
  readonly upperNeck: Point;
  readonly shoulderShift: Point;
  readonly neckShift: Point;
};

const kneeBendOf = (phase: number, kneeMax: number, amp: number): number => {
  if (amp === 0) return 0;
  const swing = Math.max(0, -Math.cos(phase + 0.28)) ** 1.35;
  const cushion = Math.max(0, Math.cos(phase + 0.7)) ** 2;
  return (swing * kneeMax + cushion * kneeMax * 0.14 + 0.03) * amp;
};

const motionOf = (rig: SideRig, frame: SideFrame): SideMotion => {
  const { walkPhase, isRun, timeSec, breath, mouthOpenY } = frame;
  const amp = clamp(frame.walkAmp, 0, 1.35);
  const stride = (isRun ? 0.52 : 0.34) * amp;
  const kneeMax = isRun ? 0.78 : 0.44;
  const hipNear = Math.sin(walkPhase) * stride;
  const hipFar = Math.sin(walkPhase + Math.PI) * stride;
  const armIdle = Math.sin(timeSec * 1.3) * 0.02;
  const leanRad = (isRun ? 0.085 : 0.036) * amp + (breath - 0.5) * 0.014;
  const breathLiftY = -breath * 2.2;
  const walkBobY = amp === 0 ? 0 : -Math.cos(2 * walkPhase) * (isRun ? 5.6 : 3.0) * amp;
  const speakNod = mouthOpenY > CLOSED_MOUTH_MAX_OPEN_Y ? Math.sin(timeSec * 6.5) * mouthOpenY * 0.045 : 0;
  const [hipX, hipY] = rig.hipsPivot;
  const bobHipY = hipY + walkBobY;
  const [shoulderX, shoulderY] = rig.shoulderPivot;
  const [neckX, neckY] = rig.neckPivot;
  const [upperShoulderX, upperShoulderY] = rotateAround(
    shoulderX,
    shoulderY + walkBobY + breathLiftY,
    hipX,
    bobHipY,
    leanRad,
  );
  const [upperNeckX, upperNeckY] = rotateAround(neckX, neckY + walkBobY + breathLiftY, hipX, bobHipY, leanRad);
  return {
    amp,
    hipNear,
    hipFar,
    kneeNear: kneeBendOf(walkPhase, kneeMax, amp),
    kneeFar: kneeBendOf(walkPhase + Math.PI, kneeMax, amp),
    armNear: -hipNear * 0.85 + armIdle,
    armFar: -hipFar * 0.85 - armIdle,
    leanRad,
    breathLiftY,
    walkBobY,
    headBobRad: leanRad + speakNod + Math.sin(walkPhase) * 0.018 * amp,
    upperShoulder: [upperShoulderX, upperShoulderY],
    upperNeck: [upperNeckX, upperNeckY],
    shoulderShift: [upperShoulderX - shoulderX, upperShoulderY - shoulderY],
    neckShift: [upperNeckX - neckX, upperNeckY - neckY],
  };
};

const thighPlacer = (role: SidePartRole, rig: SideRig, motion: SideMotion): Placer => {
  const [hipX, hipY] = rig.hipsPivot;
  const angle = role === "thigh_far" ? motion.hipFar : motion.hipNear;
  const bobHipY = hipY + motion.walkBobY;
  return ({ x, y }) => rotateAround(x, y + motion.walkBobY, hipX, bobHipY, angle);
};

const shinPlacer = (role: SidePartRole, rig: SideRig, motion: SideMotion): Placer => {
  const [hipX, hipY] = rig.hipsPivot;
  const [kneeX, kneeY] = rig.kneePivot;
  const isFar = role === "shin_far";
  const hipAngle = isFar ? motion.hipFar : motion.hipNear;
  const kneeBend = isFar ? motion.kneeFar : motion.kneeNear;
  const [rotatedKneeX, rotatedKneeY] = rotateAround(
    kneeX,
    kneeY + motion.walkBobY,
    hipX,
    hipY + motion.walkBobY,
    hipAngle,
  );
  const shiftX = rotatedKneeX - kneeX;
  const shiftY = rotatedKneeY - kneeY;
  return ({ x, y }) => rotateAround(x + shiftX, y + shiftY, rotatedKneeX, rotatedKneeY, hipAngle + kneeBend);
};

const armPlacer = (part: SidePart, rig: SideRig, motion: SideMotion): Placer => {
  const [upperX, upperY] = motion.upperShoulder;
  const [shiftX, shiftY] = motion.shoulderShift;
  const [shoulderX, shoulderY] = rig.shoulderPivot;
  const rawAngle = part.role === "arm_near" ? motion.armNear : motion.armFar;
  const elbowFlex =
    motion.amp === 0
      ? 0
      : Math.min(0, -0.08 * motion.amp - Math.max(0, -rawAngle) * 0.72 + Math.max(0, rawAngle) * 0.12);
  const elbowRestY = shoulderY + (part.bounds.y + part.bounds.h - shoulderY) * 0.44;
  const [elbowX, elbowY] = rotateAround(shoulderX + shiftX, elbowRestY + shiftY, upperX, upperY, rawAngle);
  return ({ x, y, v }) => {
    const [swungX, swungY] = rotateAround(x + shiftX, y + shiftY, upperX, upperY, rawAngle);
    const elbowWeight = smoothstep(0.42, 0.58, v);
    return rotateAround(swungX, swungY, elbowX, elbowY, elbowFlex * elbowWeight);
  };
};

const skirtPlacer = (rig: SideRig, frame: SideFrame, motion: SideMotion): Placer => {
  const [hipX, hipY] = rig.hipsPivot;
  const sway = frame.hair.sideSkirt.pos;
  const swing = Math.sin(frame.walkPhase);
  const angle = motion.hipNear * 0.1 + motion.leanRad * 0.45;
  const bobHipY = hipY + motion.walkBobY;
  return ({ x, y, u, v }) => {
    const skirtPow = v ** 1.45;
    const flareX = (-frame.velAbs * 14 - swing * motion.amp * 4.5 + sway * 5.0) * skirtPow;
    const flareStretchX = (u - 0.5) * Math.abs(swing) * motion.amp * 16 * skirtPow;
    const flareLiftY = -Math.abs(sway) * skirtPow * 2.5;
    return rotateAround(
      x + flareX + flareStretchX,
      y + motion.walkBobY + motion.breathLiftY * 0.5 + flareLiftY,
      hipX,
      bobHipY,
      angle,
    );
  };
};

const hairBendPx = (bend: SideBendSpec | null, v: number, sway: number, velAbs: number): number =>
  bend === null ? 0 : (sway * bend.swayGain - velAbs * bend.velGain) * v ** bend.pow;

const headPlacer = (part: SidePart, frame: SideFrame, motion: SideMotion): Placer => {
  const { role, pivot, bounds, bend } = part;
  const [neckDx, neckDy] = motion.neckShift;
  const [upperNeckX, upperNeckY] = motion.upperNeck;
  const lifted = (y: number): number => y + motion.breathLiftY + neckDy;
  const nod = (x: number, y: number): Point => rotateAround(x, y, upperNeckX, upperNeckY, motion.headBobRad);
  if (role === "eye_open" || role === "eye_closed") {
    const scaleY = role === "eye_closed" ? 1 : 0.28 + 0.72 * clamp(frame.eyeOpen, 0, 1.05);
    const eyePivotY = pivot[1] + motion.walkBobY;
    return ({ x, y }) => nod(x + neckDx, eyePivotY + (lifted(y) - eyePivotY) * scaleY);
  }
  if (role === "mouth_open") {
    const scaleX = 0.75 + clamp(frame.mouthOpenY, 0, 1.0) * 0.35;
    const scaleY = 0.25 + clamp(frame.mouthOpenY, 0, 1.1) * 0.95;
    const topY = bounds.y + neckDy + motion.breathLiftY;
    return ({ x, y }) => nod(pivot[0] + (x + neckDx - pivot[0]) * scaleX, topY + (lifted(y) - topY) * scaleY);
  }
  return ({ x, y, v }) => {
    const bendPx = hairBendPx(bend, v, frame.hair.sideHair.pos, frame.velAbs);
    return nod(x + neckDx + bendPx, lifted(y) - Math.abs(bendPx) * 0.14);
  };
};

const torsoPlacer = (rig: SideRig, motion: SideMotion): Placer => {
  const [hipX, hipY] = rig.hipsPivot;
  const bobHipY = hipY + motion.walkBobY;
  return ({ x, y }) => rotateAround(x, y + motion.walkBobY + motion.breathLiftY, hipX, bobHipY, motion.leanRad);
};

const placerOf = (part: SidePart, rig: SideRig, frame: SideFrame): Placer => {
  const motion = motionOf(rig, frame);
  switch (part.role) {
    case "thigh_near":
    case "thigh_far":
    case "garter":
      return thighPlacer(part.role, rig, motion);
    case "shin_near":
    case "shin_far":
      return shinPlacer(part.role, rig, motion);
    case "arm_near":
    case "arm_far":
      return armPlacer(part, rig, motion);
    case "skirt":
    case "hip_chain":
      return skirtPlacer(rig, frame, motion);
    case "head_face":
    case "eye_open":
    case "eye_closed":
    case "mouth_open":
    case "hair_back":
    case "hair_side":
    case "hair_bangs":
      return headPlacer(part, frame, motion);
    case "torso":
      return torsoPlacer(rig, motion);
  }
};

export const deformSidePart = (
  part: SidePart,
  rig: SideRig,
  rest: Float32Array,
  out: Float32Array,
  frame: SideFrame,
): void => {
  const place = placerOf(part, rig, frame);
  out.set(gridVertices(rest, part.meshCols, part.meshRows).flatMap((vertex) => place(vertex)));
};

const roleAlpha = (role: SidePartRole, frame: SideFrame): number => {
  if (role === "eye_closed") return smoothstep(0.36, 0.05, frame.eyeOpen);
  if (role === "eye_open") return smoothstep(0.06, 0.34, frame.eyeOpen);
  if (role === "mouth_open") {
    return frame.mouthOpenY <= CLOSED_MOUTH_MAX_OPEN_Y ? 0 : clamp(frame.mouthOpenY / MOUTH_ALPHA_FULL_OPEN_Y, 0, 1);
  }
  return 1;
};

export const sidePartAlpha = (part: SidePart, frame: SideFrame): number =>
  !part.visible || (part.leftOnly && !frame.left) ? 0 : roleAlpha(part.role, frame);
