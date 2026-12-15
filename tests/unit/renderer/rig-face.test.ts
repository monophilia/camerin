import { describe, expect, it } from "vitest";
import type { Expression, RigPose, VisemeWeights } from "../../../src/contract/types";
import { initialFace, mouthShapeOf, stepFace } from "../../../src/renderer/rig/face";
import type { FaceInput, FaceState } from "../../../src/renderer/rig/face";

const DT = 1 / 60;

const NO_WEIGHTS: VisemeWeights = { viseme_aa: 0, viseme_ih: 0, viseme_ou: 0, viseme_ee: 0, viseme_oh: 0 };

const FRONT_POSE: RigPose = {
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
};

const INPUT: FaceInput = {
  weights: NO_WEIGHTS,
  expression: "neutral",
  blinkClosed: 0,
  pointer: [0, 0],
  pose: FRONT_POSE,
};

const settle = (input: FaceInput, steps = 90): FaceState =>
  Array.from({ length: steps }).reduce<FaceState>((state, _, step) => stepFace(state, input, DT, (step + 1) * DT), initialFace());

const withExpression = (expression: Expression): FaceState => settle({ ...INPUT, expression });

describe("口の形", () => {
  it("tr-face-mouth: 「あ」の重みが 1 なら口の開きは 0.92、「う」が 1 なら尖らせが 0.85", () => {
    const aa = { ...NO_WEIGHTS, viseme_aa: 1 };
    const ou = { ...NO_WEIGHTS, viseme_ou: 1 };

    expect([mouthShapeOf(aa).openY, mouthShapeOf(ou).pout]).toEqual([0.92, 0.85]);
  });

  it("tr-face-rest: 重みがすべて 0 なら閉じた口。重みの合計が 1 を超えても開きは 1 を超えない", () => {
    const over = { ...NO_WEIGHTS, viseme_aa: 1, viseme_oh: 1, viseme_ee: 1 };

    expect([mouthShapeOf(NO_WEIGHTS).openY, mouthShapeOf(over).openY <= 1]).toEqual([0, true]);
  });
});

describe("顔の動き", () => {
  it("tr-face-pointer: ポインタが右に在ると、頭の向きと瞳が右へ寄っていく", () => {
    const face = settle({ ...INPUT, pointer: [1, 0] });
    const peekLeftFace = settle({ ...INPUT, pointer: [1, 0], pose: { ...FRONT_POSE, peekEdge: "left" } });

    expect([face.yaw > 0, face.eyeX > 0]).toEqual([true, true]);
    expect(Math.abs(peekLeftFace.yaw)).toBeLessThan(face.yaw / 2);
  });

  it("tr-face-expression: wink は左目だけを閉じ、starry は瞳の星を出し、neutral はどちらも出さない", () => {
    const wink = withExpression("wink");
    const starry = withExpression("starry");
    const neutral = withExpression("neutral");
    const blinking = settle({ ...INPUT, blinkClosed: 0.5 });

    expect([wink.eyeLOpen, wink.eyeROpen > 0.5, starry.starAlpha > 0, neutral.starAlpha]).toEqual([0, true, true, 0]);
    expect([blinking.eyeROpen, blinking.eyeLOpen]).toEqual([0.5, 0.5]);
  });
});
