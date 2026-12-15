import { HAIR_PHYSICS, PEEK_HAND_PARTS, RIG_PART_SETS } from "../../contract/types";
import type { RigManifest, RigPartSpec } from "../../contract/types";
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
  readonly rig: Pick<RigManifest, "headPivot" | "eyeRCenter" | "eyeLCenter" | "mouthCenter">;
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

type CurlGains = {
  readonly bendGain: number;
  readonly bendPow: number;
  readonly sweepGain: number;
  readonly sweepPow: number;
  readonly liftGain: number;
  readonly liftPow: number;
};

type HairCurl = CurlGains & { readonly bendDrive: number; readonly tipDrive: number };

const CURL_GAINS = {
  crownCap: { bendGain: 0, bendPow: 1, sweepGain: 0.7, sweepPow: 1.8, liftGain: 0, liftPow: 1 },
  backHair: { bendGain: 0.032, bendPow: 1.15, sweepGain: 8.5, sweepPow: 2.2, liftGain: 2.6, liftPow: 1.7 },
  sideOuter: { bendGain: -0.028, bendPow: 1.15, sweepGain: 4.4, sweepPow: 2.1, liftGain: 2.0, liftPow: 1.55 },
  sideInner: { bendGain: -0.026, bendPow: 1.2, sweepGain: 3.8, sweepPow: 2.2, liftGain: 1.6, liftPow: 1.5 },
  bangsC: { bendGain: -0.024, bendPow: 1.15, sweepGain: 3.0, sweepPow: 2.1, liftGain: 1.2, liftPow: 1.5 },
  bangsSide: { bendGain: -0.026, bendPow: 1.15, sweepGain: 3.4, sweepPow: 2.1, liftGain: 1.3, liftPow: 1.5 },
} as const satisfies Record<string, CurlGains>;

const idSet = (ids: readonly string[]): ReadonlySet<string> => new Set(ids);

const HEAD_IDS = idSet(RIG_PART_SETS.head);
const FRONT_HAIR_IDS = idSet(RIG_PART_SETS.frontHair);
const EYE_R_IDS = idSet(RIG_PART_SETS.eyeR);
const EYE_L_IDS = idSet(RIG_PART_SETS.eyeL);
const IRIS_IDS = idSet(RIG_PART_SETS.iris);
const MOUTH_IDS = idSet(RIG_PART_SETS.mouth);
const HAND_IDS = idSet(PEEK_HAND_PARTS.map(({ id }) => id));
const MOUTH_DEFORM_IDS = idSet(["mouth_cavity", "mouth_tongue", "mouth_teeth", "mouth_lip_open"]);

const PEEK_PARALLAX_GAIN = 0.55;

const isHeadPart = (id: string): boolean =>
  HEAD_IDS.has(id) || EYE_R_IDS.has(id) || EYE_L_IDS.has(id) || MOUTH_IDS.has(id);

const isSpeaking = (face: FaceState): boolean => face.mouth.openY > CLOSED_MOUTH_MAX_OPEN_Y;

export const headParallaxDepthAt = (id: string, v: number): readonly [number, number] => {
  if (id === "back_hair") return [lerp(-0.08, -0.52, v), lerp(-0.06, -0.34, v)];
  if (id === "hair_crown_cap") return [lerp(0.14, 0.24, v), lerp(0.12, 0.2, v)];
  if (id === "hair_side_outer_R" || id === "hair_side_outer_L") {
    return [lerp(HAIR_PHYSICS.outerDepth.root, HAIR_PHYSICS.outerDepth.tip, v), lerp(0.16, 0.4, v)];
  }
  if (id === "hair_side_inner_R" || id === "hair_side_inner_L") return [lerp(0.2, 0.62, v), lerp(0.16, 0.48, v)];
  if (id === "hair_bangs_R" || id === "hair_bangs_C" || id === "hair_bangs_L") {
    return [lerp(0.22, 0.76, v), lerp(0.18, 0.56, v)];
  }
  if (id === "ear_R" || id === "ear_L") return [-0.22, -0.15];
  if (id === "face_base") return [0.36, 0.28];
  return [0.82, 0.72];
};

const hairCurlOf = (id: string, hair: HairState): HairCurl => {
  const side = id.endsWith("_L") ? "L" : "R";
  if (id === "hair_crown_cap") return { ...CURL_GAINS.crownCap, bendDrive: 0, tipDrive: hair.bangsC.pos };
  if (id === "back_hair") {
    return { ...CURL_GAINS.backHair, bendDrive: hair.backMid.pos, tipDrive: hair.backTip.pos };
  }
  if (id.startsWith("hair_side_outer_")) {
    const drive = clampSideHairDrive(hair.sideOuter.pos, side, "outer");
    return { ...CURL_GAINS.sideOuter, bendDrive: drive, tipDrive: drive };
  }
  if (id.startsWith("hair_side_inner_")) {
    const drive = clampSideHairDrive(hair.sideInner.pos, side, "inner");
    return { ...CURL_GAINS.sideInner, bendDrive: drive, tipDrive: drive };
  }
  if (id === "hair_bangs_C") {
    const drive = clamp(hair.bangsC.pos, -1, 1);
    return { ...CURL_GAINS.bangsC, bendDrive: drive, tipDrive: drive };
  }
  const drive = clamp(hair.bangsSide.pos, -1.1, 1.1);
  return { ...CURL_GAINS.bangsSide, bendDrive: drive, tipDrive: drive };
};

const lockHair = ([x, y]: Point, v: number, pivot: Point, curl: HairCurl): Point => {
  const [bentX, bentY] = rotateAround(x, y, pivot[0], pivot[1], curl.bendDrive * curl.bendGain * v ** curl.bendPow);
  return [
    bentX + curl.tipDrive * v ** curl.sweepPow * curl.sweepGain,
    bentY - Math.abs(curl.tipDrive) * v ** curl.liftPow * curl.liftGain,
  ];
};

const eyePlacer = (id: string, frame: FrontFrame): Placer => {
  const { face, rig } = frame;
  const isRight = EYE_R_IDS.has(id);
  const centerY = (isRight ? rig.eyeRCenter : rig.eyeLCenter)[1];
  const open = isRight ? face.eyeROpen : face.eyeLOpen;
  const squashed = !id.endsWith("_closed") && !id.endsWith("_crease");
  const scaleY = squashed ? 0.28 + 0.72 * clamp(open, 0, 1.05) : 1;
  const gazed = IRIS_IDS.has(id);
  const gazeX = gazed ? face.eyeX * 5.6 : 0;
  const gazeY = gazed ? -face.eyeY * 4.4 : 0;
  return ({ x, y }) => [x + gazeX, centerY + (y - centerY) * scaleY + gazeY];
};

const browPlacer = ({ face }: FrontFrame): Placer => {
  const offsetY = -face.smile * 2.6 - face.starAlpha * 2.2 + face.pout * 1.8 - (isSpeaking(face) ? 0.9 : 0);
  return ({ x, y }) => [x, y + offsetY];
};

const mouthPlacer = (id: string, { face, rig }: FrontFrame): Placer => {
  const [mouthX, mouthY] = rig.mouthCenter;
  const upperY = mouthY - 6;
  const { openY, form } = face.mouth;
  const scaleX = isSpeaking(face) ? 0.88 + form * 0.2 : 1 + face.smile * 0.05;
  const scaleY = isSpeaking(face) ? 0.42 + openY * 0.72 : 1;
  if (id === "mouth_teeth") {
    return ({ x, y }) => [mouthX + (x - mouthX) * scaleX, upperY + (y - upperY) * (0.78 + openY * 0.25)];
  }
  if (MOUTH_DEFORM_IDS.has(id)) {
    return ({ x, y }) => [mouthX + (x - mouthX) * scaleX, upperY + (y - upperY) * scaleY];
  }
  if (id === "mouth_pout") {
    return ({ x, y }) => [
      mouthX + (x - mouthX) * (0.85 + openY * 0.32),
      mouthY + (y - mouthY) * (0.85 + openY * 0.35),
    ];
  }
  return ({ x, y }) => [mouthX + (x - mouthX) * (1 + face.smile * 0.06), y];
};

const featurePlacer = (id: string, frame: FrontFrame): Placer => {
  if (MOUTH_IDS.has(id)) return mouthPlacer(id, frame);
  if (EYE_R_IDS.has(id) || EYE_L_IDS.has(id)) return eyePlacer(id, frame);
  if (id === "brow_R" || id === "brow_L") return browPlacer(frame);
  return ({ x, y }) => [x, y];
};

const headPlacer = (part: RigPartSpec, frame: FrontFrame): Placer => {
  const { id, pivot } = part;
  const { face, rig, peek } = frame;
  const [headX, headY] = rig.headPivot;
  const rollRad = (face.roll * Math.PI) / 180;
  const bodyTurnX = peek ? 0 : face.yaw * 0.25;
  const bodyShiftY = peek ? 0 : -frame.breath * 1.9 + face.pitch * 0.08;
  const parallaxGain = peek ? PEEK_PARALLAX_GAIN : 1;
  const feature = featurePlacer(id, frame);
  const curl = FRONT_HAIR_IDS.has(id) ? hairCurlOf(id, frame.hair) : undefined;
  return (vertex) => {
    const placed = feature(vertex);
    const [hairX, hairY] = curl ? lockHair(placed, vertex.v, pivot, curl) : placed;
    const [rotatedX, rotatedY] = rotateAround(hairX, hairY, headX, headY, rollRad);
    const [dxScale, dyScale] = headParallaxDepthAt(id, vertex.v);
    return [
      rotatedX + face.yaw * 0.72 * dxScale * parallaxGain + bodyTurnX,
      rotatedY + face.pitch * 0.55 * dyScale * parallaxGain + bodyShiftY + face.headBobY,
    ];
  };
};

const bodyPlacer = (part: RigPartSpec, frame: FrontFrame): Placer => {
  const { id, pivot, physicsScale = 1 } = part;
  const { face, hair, peek, breath, timeSec, walkPhase, walkAmp, tapBounce } = frame;
  const armSide = id === "arm_R" ? -1 : id === "arm_L" ? 1 : 0;
  const walkSwing = Math.sin(walkPhase * 0.5) * 0.145 * walkAmp * armSide;
  const tapLift = -tapBounce * 0.11 * armSide;
  const idleArm = (Math.sin(timeSec * 1.15) * 0.024 + (breath - 0.5) * 0.032) * armSide + hair.cloth.pos * 0.004;
  const armAngle = armSide === 0 ? 0 : idleArm + walkSwing + tapLift;
  const bodyTurnX = peek ? 0 : face.yaw * 0.25;
  const bodyShiftY = peek ? 0 : -breath * 1.9 + face.pitch * 0.08;
  const chestLift = id === "jacket_torso" || id === "ribbon_chest" ? -breath * 2.2 : bodyShiftY;
  const isSkirt = id === "skirt_pleated";
  const isRibbon = id === "ribbon_chest" || id === "hip_pouch_ribbon_L";
  return ({ x, y, v }) => {
    const [armX, armY] = rotateAround(x, y, pivot[0], pivot[1], armAngle);
    const swayPow = isSkirt ? v ** 1.55 : isRibbon ? v ** 1.45 : 0;
    const clothSwayX = hair.cloth.pos * swayPow * 8.5 + Math.sin(walkPhase) * walkAmp * swayPow * 4.5;
    const swayX = isSkirt ? clothSwayX : isRibbon ? hair.ribbon.pos * swayPow * 9.0 * physicsScale : 0;
    const swayY = isSkirt || isRibbon ? -Math.abs(hair.ribbon.pos) * swayPow * 1.6 * physicsScale : 0;
    return [armX + bodyTurnX + swayX, armY + chestLift + swayY];
  };
};

const handPlacer = (id: string, timeSec: number): Placer => {
  const side = id === "peek_hand_R" ? -1 : 1;
  const swayX = Math.sin(timeSec * 1.6) * 0.8 * side;
  return ({ x, y, v }) => [x + swayX, y + Math.sin(timeSec * 2.5 + side * 0.4) * 1.2 * (1 - v)];
};

const placerOf = (part: RigPartSpec, frame: FrontFrame): Placer => {
  if (HAND_IDS.has(part.id)) return handPlacer(part.id, frame.timeSec);
  if (!isHeadPart(part.id)) return bodyPlacer(part, frame);
  return headPlacer(part, frame);
};

export const deformFrontPart = (part: RigPartSpec, rest: Float32Array, out: Float32Array, frame: FrontFrame): void => {
  const place = placerOf(part, frame);
  out.set(gridVertices(rest, part.meshCols, part.meshRows).flatMap((vertex) => place(vertex)));
};

const eyeAlpha = (id: string, open: number, starAlpha: number): number => {
  if (id.endsWith("_closed")) return smoothstep(0.36, 0.05, open);
  if (id.endsWith("_starry")) return starAlpha * smoothstep(0.12, 0.42, open);
  if (id.endsWith("_crease")) return 0.35 + 0.65 * smoothstep(0.05, 0.4, open);
  return smoothstep(0.06, 0.34, open);
};

const mouthAlpha = (id: string, face: FaceState): number => {
  const speaking = isSpeaking(face);
  const openAlpha = speaking ? clamp(face.mouth.openY / MOUTH_ALPHA_FULL_OPEN_Y, 0, 1) : 0;
  const poutBlend = speaking ? clamp(face.mouth.pout, 0, 1) : face.pout;
  if (id === "mouth_closed") return speaking ? 1 - openAlpha : 1 - poutBlend;
  if (id === "mouth_pout") return speaking ? openAlpha * poutBlend : poutBlend;
  if (id === "mouth_teeth") return openAlpha * (1 - poutBlend) * clamp(1 - face.mouth.pout * 0.85, 0.15, 1);
  return openAlpha * (1 - poutBlend);
};

const baseAlpha = (id: string, frame: FrontFrame): number => {
  const { face, peek } = frame;
  if (HAND_IDS.has(id)) return peek ? 1 : 0;
  if (peek && !isHeadPart(id)) return 0;
  if (EYE_R_IDS.has(id)) return eyeAlpha(id, face.eyeROpen, face.starAlpha);
  if (EYE_L_IDS.has(id)) return eyeAlpha(id, face.eyeLOpen, face.starAlpha);
  if (MOUTH_IDS.has(id)) return mouthAlpha(id, face);
  return 1;
};

export const frontPartAlpha = (part: RigPartSpec, frame: FrontFrame): number =>
  baseAlpha(part.id, frame) * part.opacity;
