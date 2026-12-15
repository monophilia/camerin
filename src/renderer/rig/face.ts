import { BEHAVIOR, VISEMES, VISEME_MOUTH_POSES } from "../../contract/types";
import type { Expression, MouthShape, RigPose, VisemeWeights } from "../../contract/types";
import { stageRotationRad } from "./framing";
import { clamp } from "./math";

export type FaceInput = {
  readonly weights: VisemeWeights;
  readonly expression: Expression;
  readonly blinkClosed: number;
  readonly pointer: readonly [number, number];
  readonly pose: RigPose;
};

export type FaceState = {
  readonly mouth: MouthShape;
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

const MIN_STEP_SEC = 0.001;
const POINTER_FOLLOW_RATE = 8;
const EXPRESSION_EASE_RATE = 12;
const EXPRESSION_SETTLE = 0.001;

export const mouthShapeOf = (weights: VisemeWeights): MouthShape => {
  const total = VISEMES.reduce((sum, viseme) => sum + weights[viseme], 0);
  const scale = total > 1 ? 1 / total : 1;
  const blended = [
    ...VISEMES.map((viseme) => ({ weight: weights[viseme] * scale, pose: VISEME_MOUTH_POSES[viseme] })),
    { weight: Math.max(0, 1 - total), pose: VISEME_MOUTH_POSES.rest },
  ];
  const mix = (pick: (shape: MouthShape) => number): number =>
    blended.reduce((sum, { weight, pose }) => sum + weight * pick(pose), 0);
  return { openY: mix((shape) => shape.openY), form: mix((shape) => shape.form), pout: mix((shape) => shape.pout) };
};

export const initialFace = (): FaceState => ({
  mouth: VISEME_MOUTH_POSES.rest,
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
  headTracked: false,
});

const approach = (value: number, target: number, rate: number, dtSec: number): number =>
  value + (target - value) * (1 - Math.exp(-dtSec * rate));

const easeExpression = (value: number, target: number, dtSec: number): number => {
  const next = approach(value, target, EXPRESSION_EASE_RATE, dtSec);
  return Math.abs(target - next) < EXPRESSION_SETTLE ? target : next;
};

const weightOf = (expression: Expression, wanted: Expression): number => (expression === wanted ? 1 : 0);

export const stepFace = (state: FaceState, input: FaceInput, dtSec: number, timeSec: number): FaceState => {
  const dt = clamp(dtSec, MIN_STEP_SEC, BEHAVIOR.maxStepSec);
  const mouth = mouthShapeOf(input.weights);

  const happy = easeExpression(state.happy, weightOf(input.expression, "happy"), dt);
  const wink = easeExpression(state.wink, weightOf(input.expression, "wink"), dt);
  const pout = easeExpression(state.pout, weightOf(input.expression, "pout"), dt);
  const starAlpha = easeExpression(state.starAlpha, weightOf(input.expression, "starry"), dt);
  const squint = 1 - happy * 0.96;
  const starBoost = starAlpha * 0.04;
  const eyeOpenness = 1 - input.blinkClosed;

  const unrotated = -stageRotationRad(input.pose);
  const [rawX, rawY] = input.pointer;
  const pointerX = rawX * Math.cos(unrotated) - rawY * Math.sin(unrotated);
  const pointerY = rawX * Math.sin(unrotated) + rawY * Math.cos(unrotated);
  const followX = approach(
    state.follow[0],
    pointerX * 0.8 + Math.sin(timeSec * 0.55) * 0.14,
    POINTER_FOLLOW_RATE,
    dt,
  );
  const followY = approach(
    state.follow[1],
    pointerY * 0.65 + Math.cos(timeSec * 0.42) * 0.1,
    POINTER_FOLLOW_RATE,
    dt,
  );

  const yaw = clamp(followX * 14 + input.pose.headYawBias + Math.sin(timeSec * 0.72) * 1.2, -20, 20);
  const pitch = followY * 9 + Math.sin(timeSec * 6.5) * mouth.openY * 1.4;
  const roll = followX * 3.8 + Math.sin(timeSec * 0.48) * 1.4;

  return {
    mouth,
    eyeROpen: (clamp(squint, 0, 1.05) + starBoost) * eyeOpenness,
    eyeLOpen: (clamp(squint - wink, 0, 1.05) + starBoost) * eyeOpenness,
    happy,
    wink,
    pout,
    starAlpha,
    smile: happy + wink * 0.45,
    follow: [followX, followY],
    eyeX: followX * 0.9,
    eyeY: -followY * 0.75,
    yaw,
    pitch,
    roll,
    yawVel: state.headTracked ? clamp((yaw - state.yaw) / dt, -90, 90) : 0,
    rollVel: state.headTracked ? clamp((roll - state.roll) / dt, -40, 40) : 0,
    pitchVel: state.headTracked ? clamp((pitch - state.pitch) / dt, -60, 60) : 0,
    headBobY: mouth.openY * 1.1,
    headTracked: true,
  };
};
