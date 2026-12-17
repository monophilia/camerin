import type {
  EyeAlphaKind,
  EyeSpec,
  FrontPart,
  FrontRig,
  HairSpec,
  MouthShapeKind,
  PeekVisibility,
  RigSide,
  SwaySpec,
} from "../../contract/types";
import type { FaceState } from "./face";
import {
  CLOSED_MOUTH_MAX_OPEN_Y,
  MOUTH_ALPHA_FULL_OPEN_Y,
  clamp,
  gridVertices,
  lerp,
  rotateAround,
  smoothstep,
} from "./math";
import type { GridVertex, Point } from "./math";
import { clampSideHairDrive } from "./physics";
import type { HairState } from "./physics";

export type FrontFrame = {
  readonly rig: Pick<FrontRig, "headPivot" | "eyeRCenter" | "eyeLCenter" | "mouthCenter">;
  readonly face: FaceState;
  readonly hair: HairState;
  readonly timeSec: number;
  readonly breath: number;
  readonly walkPhase: number;
  readonly walkAmp: number;
  readonly tapBounce: number;
  readonly peek: boolean;
};

type Placer = (vertex: GridVertex) => Point;

type HairCurl = { readonly spec: HairSpec; readonly bendDrive: number; readonly tipDrive: number };

const PEEK_PARALLAX_GAIN = 0.55;

const SIDE_SIGN = { R: -1, L: 1 } as const satisfies Readonly<Record<RigSide, number>>;

const sideSign = (side: RigSide | null): number => (side === null ? 0 : SIDE_SIGN[side]);

const isSpeaking = (face: FaceState): boolean => face.mouth.openY > CLOSED_MOUTH_MAX_OPEN_Y;

const hairCurlOf = (spec: HairSpec, state: HairState): HairCurl => {
  const drive = (spring: keyof HairState): number => {
    const { pos } = state[spring];
    if (spec.sideGuard !== null) return clampSideHairDrive(pos, spec.sideGuard.side, spec.sideGuard.kind);
    if (spec.driveLimit !== null) return clamp(pos, -spec.driveLimit, spec.driveLimit);
    return pos;
  };
  return { spec, bendDrive: spec.bendSpring === null ? 0 : drive(spec.bendSpring), tipDrive: drive(spec.tipSpring) };
};

const lockHair = ([x, y]: Point, v: number, pivot: Point, { spec, bendDrive, tipDrive }: HairCurl): Point => {
  const [bentX, bentY] = rotateAround(x, y, pivot[0], pivot[1], bendDrive * spec.bendGain * v ** spec.bendPow);
  return [
    bentX + tipDrive * v ** spec.sweepPow * spec.sweepGain,
    bentY - Math.abs(tipDrive) * v ** spec.liftPow * spec.liftGain,
  ];
};

const eyePlacer = (eye: EyeSpec, frame: FrontFrame): Placer => {
  const { face, rig } = frame;
  const isRight = eye.side === "R";
  const centerY = (isRight ? rig.eyeRCenter : rig.eyeLCenter)[1];
  const open = isRight ? face.eyeROpen : face.eyeLOpen;
  const scaleY = eye.squash ? 0.28 + 0.72 * clamp(open, 0, 1.05) : 1;
  const gazeX = eye.gaze ? face.eyeX * 5.6 : 0;
  const gazeY = eye.gaze ? -face.eyeY * 4.4 : 0;
  return ({ x, y }) => [x + gazeX, centerY + (y - centerY) * scaleY + gazeY];
};

const browPlacer = ({ face }: FrontFrame): Placer => {
  const offsetY = -face.smile * 2.6 - face.starAlpha * 2.2 + face.pout * 1.8 - (isSpeaking(face) ? 0.9 : 0);
  return ({ x, y }) => [x, y + offsetY];
};

const mouthPlacer = (shape: MouthShapeKind, { face, rig }: FrontFrame): Placer => {
  const [mouthX, mouthY] = rig.mouthCenter;
  const upperY = mouthY - 6;
  const { openY, form } = face.mouth;
  const scaleX = isSpeaking(face) ? 0.88 + form * 0.2 : 1 + face.smile * 0.05;
  const scaleY = isSpeaking(face) ? 0.42 + openY * 0.72 : 1;
  switch (shape) {
    case "teeth":
      return ({ x, y }) => [mouthX + (x - mouthX) * scaleX, upperY + (y - upperY) * (0.78 + openY * 0.25)];
    case "open":
      return ({ x, y }) => [mouthX + (x - mouthX) * scaleX, upperY + (y - upperY) * scaleY];
    case "pout":
      return ({ x, y }) => [
        mouthX + (x - mouthX) * (0.85 + openY * 0.32),
        mouthY + (y - mouthY) * (0.85 + openY * 0.35),
      ];
    case "closed":
      return ({ x, y }) => [mouthX + (x - mouthX) * (1 + face.smile * 0.06), y];
  }
};

const featurePlacer = ({ eye, mouth, brow }: FrontPart, frame: FrontFrame): Placer => {
  if (eye !== null) return eyePlacer(eye, frame);
  if (mouth !== null) return mouthPlacer(mouth, frame);
  if (brow) return browPlacer(frame);
  return ({ x, y }) => [x, y];
};

const headPlacer = (part: FrontPart, frame: FrontFrame): Placer => {
  const { pivot, parallax, hair } = part;
  const { face, rig, peek } = frame;
  const [headX, headY] = rig.headPivot;
  const rollRad = (face.roll * Math.PI) / 180;
  const bodyTurnX = peek ? 0 : face.yaw * 0.25;
  const bodyShiftY = peek ? 0 : -frame.breath * 1.9 + face.pitch * 0.08;
  const parallaxGain = peek ? PEEK_PARALLAX_GAIN : 1;
  const feature = featurePlacer(part, frame);
  const curl = hair === null ? undefined : hairCurlOf(hair, frame.hair);
  return (vertex) => {
    const placed = feature(vertex);
    const [hairX, hairY] = curl ? lockHair(placed, vertex.v, pivot, curl) : placed;
    const [rotatedX, rotatedY] = rotateAround(hairX, hairY, headX, headY, rollRad);
    const dxScale = lerp(parallax.x[0], parallax.x[1], vertex.v);
    const dyScale = lerp(parallax.y[0], parallax.y[1], vertex.v);
    return [
      rotatedX + face.yaw * 0.72 * dxScale * parallaxGain + bodyTurnX,
      rotatedY + face.pitch * 0.55 * dyScale * parallaxGain + bodyShiftY + face.headBobY,
    ];
  };
};

const swayOffset = (sway: SwaySpec, v: number, { hair, walkPhase, walkAmp }: FrontFrame): Point => {
  const swayPow = v ** sway.pow;
  return [
    hair[sway.spring].pos * swayPow * sway.gainX * sway.scale +
      Math.sin(walkPhase) * walkAmp * swayPow * sway.walkGainX,
    -Math.abs(hair[sway.liftSpring].pos) * swayPow * sway.liftGain * sway.scale,
  ];
};

const bodyPlacer = (part: FrontPart, frame: FrontFrame): Placer => {
  const { pivot, arm, chestLift, sway } = part;
  const { face, hair, peek, breath, timeSec, walkPhase, walkAmp, tapBounce } = frame;
  const armSide = sideSign(arm);
  const walkSwing = Math.sin(walkPhase * 0.5) * 0.145 * walkAmp * armSide;
  const tapLift = -tapBounce * 0.11 * armSide;
  const idleArm = (Math.sin(timeSec * 1.15) * 0.024 + (breath - 0.5) * 0.032) * armSide + hair.cloth.pos * 0.004;
  const armAngle = armSide === 0 ? 0 : idleArm + walkSwing + tapLift;
  const bodyTurnX = peek ? 0 : face.yaw * 0.25;
  const bodyShiftY = peek ? 0 : -breath * 1.9 + face.pitch * 0.08;
  const liftY = chestLift ? -breath * 2.2 : bodyShiftY;
  return ({ x, y, v }) => {
    const [armX, armY] = rotateAround(x, y, pivot[0], pivot[1], armAngle);
    const [swayX, swayY] = sway === null ? [0, 0] : swayOffset(sway, v, frame);
    return [armX + bodyTurnX + swayX, armY + liftY + swayY];
  };
};

const handPlacer = ({ hand }: FrontPart, timeSec: number): Placer => {
  const side = sideSign(hand);
  const swayX = Math.sin(timeSec * 1.6) * 0.8 * side;
  return ({ x, y, v }) => [x + swayX, y + Math.sin(timeSec * 2.5 + side * 0.4) * 1.2 * (1 - v)];
};

const placerOf = (part: FrontPart, frame: FrontFrame): Placer => {
  switch (part.anchor) {
    case "peek-hand":
      return handPlacer(part, frame.timeSec);
    case "body":
      return bodyPlacer(part, frame);
    case "head":
      return headPlacer(part, frame);
  }
};

export const deformFrontPart = (part: FrontPart, rest: Float32Array, out: Float32Array, frame: FrontFrame): void => {
  const place = placerOf(part, frame);
  out.set(gridVertices(rest, part.meshCols, part.meshRows).flatMap((vertex) => place(vertex)));
};

const eyeAlpha = (kind: EyeAlphaKind, open: number, starAlpha: number): number => {
  switch (kind) {
    case "closed":
      return smoothstep(0.36, 0.05, open);
    case "starry":
      return starAlpha * smoothstep(0.12, 0.42, open);
    case "crease":
      return 0.35 + 0.65 * smoothstep(0.05, 0.4, open);
    case "open":
      return smoothstep(0.06, 0.34, open);
  }
};

const mouthAlpha = (shape: MouthShapeKind, face: FaceState): number => {
  const speaking = isSpeaking(face);
  const openAlpha = speaking ? clamp(face.mouth.openY / MOUTH_ALPHA_FULL_OPEN_Y, 0, 1) : 0;
  const poutBlend = speaking ? clamp(face.mouth.pout, 0, 1) : face.pout;
  switch (shape) {
    case "closed":
      return speaking ? 1 - openAlpha : 1 - poutBlend;
    case "pout":
      return speaking ? openAlpha * poutBlend : poutBlend;
    case "teeth":
      return openAlpha * (1 - poutBlend) * clamp(1 - face.mouth.pout * 0.85, 0.15, 1);
    case "open":
      return openAlpha * (1 - poutBlend);
  }
};

const shapeAlpha = ({ eye, mouth }: FrontPart, { face }: FrontFrame): number => {
  if (eye !== null) return eyeAlpha(eye.alpha, eye.side === "R" ? face.eyeROpen : face.eyeLOpen, face.starAlpha);
  if (mouth !== null) return mouthAlpha(mouth, face);
  return 1;
};

const isHiddenByPeek = (visibility: PeekVisibility, peek: boolean): boolean =>
  peek ? visibility === "hide" : visibility === "only";

export const frontPartAlpha = (part: FrontPart, frame: FrontFrame): number =>
  !part.visible || isHiddenByPeek(part.peek, frame.peek) ? 0 : shapeAlpha(part, frame) * part.opacity;
