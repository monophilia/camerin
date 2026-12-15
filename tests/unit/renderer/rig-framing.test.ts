import { describe, expect, it } from "vitest";
import type { PartBounds, RigManifest, RigPose, SideRigManifest } from "../../../src/contract/types";
import { hitRect, resolveFraming, stageTransform } from "../../../src/renderer/rig/framing";
import type { StageTransform } from "../../../src/renderer/rig/framing";

const FRONT_RIG: RigManifest = {
  schema: 2,
  headPivot: [576, 340.6],
  neckPivot: [576, 366.9],
  eyeLCenter: [619, 261],
  eyeRCenter: [538, 260.5],
  mouthCenter: [577.5, 312.5],
  canvasWidth: 1152,
  canvasHeight: 1536,
  parts: [],
};

const SIDE_RIG: SideRigManifest = {
  schema: 1,
  canvasWidth: 640,
  canvasHeight: 1280,
  floorY: 1210,
  bodyHeight: 1150,
  hipsPivot: [324, 654],
  kneePivot: [320, 904],
  shoulderPivot: [312, 326],
  neckPivot: [318, 276],
  headPivot: [322, 240],
  parts: [],
};

const RIGS = { front: FRONT_RIG, side: SIDE_RIG };
const VIEW = { width: 1280, height: 800, bottomInset: 0 };

const FRONT_POSE: RigPose = {
  state: "front",
  view: "front",
  visible: true,
  anchorXRatio: 0.5,
  offsetYPx: 0,
  scaleMul: 1,
  walkPhase: 0,
  walkAmp: 0,
  bodyLeanDeg: 4.2,
  headYawBias: 0,
  velX: 0,
  peekEdge: "none",
  peekSlidePx: 0,
  peekTiltRad: 0.03,
  handsAlpha: 0,
  tapBounce: 0,
};

const SIDE_POSE: RigPose = { ...FRONT_POSE, state: "roam_walk", view: "side_right" };

const screenOf = (transform: StageTransform, [x, y]: readonly [number, number]): readonly [number, number] => {
  const relX = (x - transform.pivot[0]) * transform.flipX;
  const relY = y - transform.pivot[1];
  const cos = Math.cos(transform.rotationRad);
  const sin = Math.sin(transform.rotationRad);
  return [
    transform.anchor[0] + (relX * cos - relY * sin) * transform.scale,
    transform.anchor[1] + (relX * sin + relY * cos) * transform.scale,
  ];
};

const contains = (rect: PartBounds | null, [x, y]: readonly [number, number]): boolean =>
  rect !== null && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;

describe("画角の決定", () => {
  it("tr-framing-auto: 自動の画角は、幅 767px で胸上、768px で腰上", () => {
    expect([resolveFraming("auto", 767), resolveFraming("auto", 768)]).toEqual(["chest", "waist"]);
  });

  it("tr-framing-override: 腰上か胸上を選ぶと、幅によらずその画角になる", () => {
    expect([resolveFraming("waist", 400), resolveFraming("chest", 1600)]).toEqual(["waist", "chest"]);
  });
});

describe("リグ座標から画面への変換", () => {
  it("tr-framing-front: 正面リグは、下端が画面の下端に合い、横の中央が画面の中央に合う", () => {
    const transform = stageTransform(FRONT_POSE, "waist", VIEW, RIGS);

    expect(screenOf(transform, [576, 755])).toEqual([640, 800]);
  });

  it("tr-framing-rotation: ステージの回転は、正面で体の傾き、横向きで 0、左右の覗き込みで ±90 度 + 傾き、下からの覗き込みで傾きだけ", () => {
    const rotationOf = (pose: RigPose): number => stageTransform(pose, "waist", VIEW, RIGS).rotationRad;
    const front = rotationOf(FRONT_POSE);
    const side = rotationOf(SIDE_POSE);
    const peekLeft = rotationOf({ ...FRONT_POSE, state: "peek_left", peekEdge: "left" });
    const peekRight = rotationOf({ ...FRONT_POSE, state: "peek_right", peekEdge: "right" });
    const peekBottom = rotationOf({ ...FRONT_POSE, state: "peek_bottom", peekEdge: "bottom" });

    expect([front, side, peekLeft, peekRight, peekBottom]).toEqual([
      (4.2 * Math.PI) / 180,
      0,
      Math.PI / 2 + 0.03,
      -Math.PI / 2 + 0.03,
      0.03,
    ]);
  });

  it("tr-framing-inset: 下端の空きを指定すると、横向きリグの床がその分だけ上がる", () => {
    const floorOf = (bottomInset: number): number =>
      screenOf(stageTransform(SIDE_POSE, "waist", { ...VIEW, bottomInset }, RIGS), [SIDE_RIG.canvasWidth / 2, SIDE_RIG.floorY])[1];
    const floorYWithout = floorOf(0);
    const floorYWithInset = floorOf(120);

    expect(floorYWithInset).toBe(floorYWithout - (120 - 22));
  });
});

describe("当たり判定", () => {
  it("tr-framing-hit: 正面の当たり判定は、顔の位置で当たり、画面の隅で外れ、見えない姿勢では常に外れる", () => {
    const transform = stageTransform(FRONT_POSE, "waist", VIEW, RIGS);
    const face = screenOf(transform, FRONT_RIG.mouthCenter);
    const hitAtFace = contains(hitRect(FRONT_POSE, "waist", transform), face);
    const hitAtCorner = contains(hitRect(FRONT_POSE, "waist", transform), [0, 0]);
    const hitWhenInvisible = contains(hitRect({ ...FRONT_POSE, visible: false }, "waist", transform), face);

    expect([hitAtFace, hitAtCorner, hitWhenInvisible]).toEqual([true, false, false]);
  });
});
