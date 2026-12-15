import type { SidePartRole, SidePartSpec, SideRigManifest } from "../../contract/types";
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
  readonly headBobRad: number;
  readonly upperShoulder: Point;
  readonly upperNeck: Point;
  readonly shoulderShift: Point;
  readonly neckShift: Point;
};

const motionOf = (rig: SideRigManifest, frame: SideFrame): SideMotion => {
  const { walkPhase, isRun, timeSec, breath, mouthOpenY } = frame;
  const amp = clamp(frame.walkAmp, 0, 1.35);
  const stride = (isRun ? 0.52 : 0.34) * amp;
  const kneeMax = isRun ? 0.78 : 0.44;
  const hipNear = Math.sin(walkPhase) * stride;
  const hipFar = Math.sin(walkPhase + Math.PI) * stride;
  const armIdle = Math.sin(timeSec * 1.3) * 0.02;
  const leanRad = (isRun ? 0.085 : 0.036) * amp + (breath - 0.5) * 0.014;
  const breathLiftY = -breath * 2.2;
  const speakNod = mouthOpenY > CLOSED_MOUTH_MAX_OPEN_Y ? Math.sin(timeSec * 6.5) * mouthOpenY * 0.045 : 0;
  const [hipX, hipY] = rig.hipsPivot;
  const [shoulderX, shoulderY] = rig.shoulderPivot;
  const [neckX, neckY] = rig.neckPivot;
  const [upperShoulderX, upperShoulderY] = rotateAround(shoulderX, shoulderY + breathLiftY, hipX, hipY, leanRad);
  const [upperNeckX, upperNeckY] = rotateAround(neckX, neckY + breathLiftY, hipX, hipY, leanRad);
  return {
    amp,
    hipNear,
    hipFar,
    kneeNear: Math.max(0, -Math.cos(walkPhase)) * kneeMax * amp + 0.04 * amp,
    kneeFar: Math.max(0, -Math.cos(walkPhase + Math.PI)) * kneeMax * amp + 0.04 * amp,
    armNear: -hipNear * 0.85 + armIdle,
    armFar: -hipFar * 0.85 - armIdle,
    leanRad,
    breathLiftY,
    headBobRad: leanRad + speakNod + Math.sin(walkPhase) * 0.018 * amp,
    upperShoulder: [upperShoulderX, upperShoulderY],
    upperNeck: [upperNeckX, upperNeckY],
    shoulderShift: [upperShoulderX - shoulderX, upperShoulderY - shoulderY],
    neckShift: [upperNeckX - neckX, upperNeckY - neckY],
  };
};

const thighPlacer = (role: SidePartRole, rig: SideRigManifest, motion: SideMotion): Placer => {
  const [hipX, hipY] = rig.hipsPivot;
  const angle = role === "thigh_far" ? motion.hipFar : motion.hipNear;
  return ({ x, y }) => rotateAround(x, y, hipX, hipY, angle);
};

const shinPlacer = (role: SidePartRole, rig: SideRigManifest, motion: SideMotion): Placer => {
  const [hipX, hipY] = rig.hipsPivot;
  const [kneeX, kneeY] = rig.kneePivot;
  const isFar = role === "shin_far";
  const hipAngle = isFar ? motion.hipFar : motion.hipNear;
  const kneeBend = isFar ? motion.kneeFar : motion.kneeNear;
  const [rotatedKneeX, rotatedKneeY] = rotateAround(kneeX, kneeY, hipX, hipY, hipAngle);
  const shiftX = rotatedKneeX - kneeX;
  const shiftY = rotatedKneeY - kneeY;
  return ({ x, y }) => rotateAround(x + shiftX, y + shiftY, rotatedKneeX, rotatedKneeY, hipAngle + kneeBend);
};

const armPlacer = (role: SidePartRole, motion: SideMotion): Placer => {
  const [upperX, upperY] = motion.upperShoulder;
  const [shiftX, shiftY] = motion.shoulderShift;
  const rawAngle = role === "arm_near" ? motion.armNear : motion.armFar;
  return ({ x, y, v }) => {
    const elbowFactor = v > 0.45 ? ((v - 0.45) / 0.55) ** 1.35 : 0;
    const elbowFlex = (-0.09 - Math.max(0, rawAngle) * 0.45) * motion.amp * elbowFactor;
    return rotateAround(x + shiftX, y + shiftY, upperX, upperY, rawAngle + elbowFlex);
  };
};

const skirtPlacer = (rig: SideRigManifest, frame: SideFrame, motion: SideMotion): Placer => {
  const [hipX, hipY] = rig.hipsPivot;
  const sway = frame.hair.sideSkirt.pos;
  const swing = Math.sin(frame.walkPhase);
  const angle = motion.hipNear * 0.1 + motion.leanRad * 0.45;
  return ({ x, y, u, v }) => {
    const skirtPow = v ** 1.45;
    const flareX = (-frame.velAbs * 14 - swing * motion.amp * 4.5 + sway * 5.0) * skirtPow;
    const flareStretchX = (u - 0.5) * Math.abs(swing) * motion.amp * 16 * skirtPow;
    const flareLiftY = -Math.abs(sway) * skirtPow * 2.5;
    return rotateAround(x + flareX + flareStretchX, y + motion.breathLiftY * 0.5 + flareLiftY, hipX, hipY, angle);
  };
};

const hairBendPx = (role: SidePartRole, v: number, sway: number, velAbs: number): number => {
  if (role === "hair_back") return (sway * 11.5 - velAbs * 19.0) * v ** 1.45;
  if (role === "hair_side") return (sway * 9.5 - velAbs * 14.0) * v ** 1.45;
  if (role === "hair_bangs") return (sway * 5.2 - velAbs * 7.5) * v ** 1.35;
  return 0;
};

const headPlacer = (part: SidePartSpec, frame: SideFrame, motion: SideMotion): Placer => {
  const { role, pivot, bounds } = part;
  const [neckDx, neckDy] = motion.neckShift;
  const [upperNeckX, upperNeckY] = motion.upperNeck;
  const lifted = (y: number): number => y + motion.breathLiftY + neckDy;
  const nod = (x: number, y: number): Point => rotateAround(x, y, upperNeckX, upperNeckY, motion.headBobRad);
  if (role === "eye_open" || role === "eye_closed") {
    const scaleY = role === "eye_closed" ? 1 : 0.28 + 0.72 * clamp(frame.eyeOpen, 0, 1.05);
    return ({ x, y }) => nod(x + neckDx, pivot[1] + (lifted(y) - pivot[1]) * scaleY);
  }
  if (role === "mouth_open") {
    const scaleX = 0.75 + clamp(frame.mouthOpenY, 0, 1.0) * 0.35;
    const scaleY = 0.25 + clamp(frame.mouthOpenY, 0, 1.1) * 0.95;
    const topY = bounds.y + neckDy + motion.breathLiftY;
    return ({ x, y }) => nod(pivot[0] + (x + neckDx - pivot[0]) * scaleX, topY + (lifted(y) - topY) * scaleY);
  }
  return ({ x, y, v }) => {
    const bendPx = hairBendPx(role, v, frame.hair.sideHair.pos, frame.velAbs);
    return nod(x + neckDx + bendPx, lifted(y) - Math.abs(bendPx) * 0.14);
  };
};

const torsoPlacer = (rig: SideRigManifest, motion: SideMotion): Placer => {
  const [hipX, hipY] = rig.hipsPivot;
  return ({ x, y }) => rotateAround(x, y + motion.breathLiftY, hipX, hipY, motion.leanRad);
};

const placerOf = (part: SidePartSpec, rig: SideRigManifest, frame: SideFrame): Placer => {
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
      return armPlacer(part.role, motion);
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
  part: SidePartSpec,
  rig: SideRigManifest,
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

export const sidePartAlpha = (part: SidePartSpec, frame: SideFrame): number =>
  part.leftOnly === true && !frame.left ? 0 : roleAlpha(part.role, frame);
