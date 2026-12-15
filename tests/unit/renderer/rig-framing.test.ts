import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { PartBounds, RigPose } from "../../../src/contract/types";
import { hitRect, resolveFraming, stageTransform } from "../../../src/renderer/rig/framing";
import type { StageTransform } from "../../../src/renderer/rig/framing";
import { loadDefaultModel, loadModelFromDir } from "../../helpers/rig-assets";

const MODEL = loadDefaultModel();
const MINI_COSTUME = loadModelFromDir(fileURLToPath(new URL("../../fixtures/models/mini-costume", import.meta.url)));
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
const PEEK_BOTTOM_POSE: RigPose = { ...FRONT_POSE, state: "peek_bottom", peekEdge: "bottom" };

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
    const transform = stageTransform(FRONT_POSE, "waist", VIEW, MODEL);

    expect(screenOf(transform, [576, 755])).toEqual([640, 800]);
  });

  it("tr-framing-rotation: ステージの回転は、正面で体の傾き、横向きで 0、左右の覗き込みで ±90 度 + 傾き、下からの覗き込みで傾きだけ", () => {
    const rotationOf = (pose: RigPose): number => stageTransform(pose, "waist", VIEW, MODEL).rotationRad;
    const front = rotationOf(FRONT_POSE);
    const side = rotationOf(SIDE_POSE);
    const peekLeft = rotationOf({ ...FRONT_POSE, state: "peek_left", peekEdge: "left" });
    const peekRight = rotationOf({ ...FRONT_POSE, state: "peek_right", peekEdge: "right" });
    const peekBottom = rotationOf(PEEK_BOTTOM_POSE);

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
      screenOf(stageTransform(SIDE_POSE, "waist", { ...VIEW, bottomInset }, MODEL), [MODEL.side.canvasWidth / 2, MODEL.side.floorY])[1];
    const floorYWithout = floorOf(0);
    const floorYWithInset = floorOf(120);

    expect(floorYWithInset).toBe(floorYWithout - (120 - 22));
  });

  it("tr-framing-layout: モデルの layout に peek.clipY だけがあると、覗き込みの回転の軸の y はその値で、腰上の下端は既定の値になる", () => {
    const peekPivotY = stageTransform(PEEK_BOTTOM_POSE, "waist", VIEW, MINI_COSTUME).pivot[1];
    const waistPivotY = stageTransform(FRONT_POSE, "waist", VIEW, MINI_COSTUME).pivot[1];

    expect([peekPivotY, waistPivotY]).toEqual([335, 755]);
  });
});

describe("当たり判定", () => {
  it("tr-framing-hit: 正面の当たり判定は、顔の位置で当たり、画面の隅で外れ、見えない姿勢では常に外れる", () => {
    const transform = stageTransform(FRONT_POSE, "waist", VIEW, MODEL);
    const face = screenOf(transform, MODEL.front.mouthCenter);
    const hitAtFace = contains(hitRect(FRONT_POSE, "waist", transform, MODEL.layout), face);
    const hitAtCorner = contains(hitRect(FRONT_POSE, "waist", transform, MODEL.layout), [0, 0]);
    const hitWhenInvisible = contains(hitRect({ ...FRONT_POSE, visible: false }, "waist", transform, MODEL.layout), face);

    expect([hitAtFace, hitAtCorner, hitWhenInvisible]).toEqual([true, false, false]);
  });
});
