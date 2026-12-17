import { describe, expect, it } from "vitest";
import { PEEK_VISIBILITIES, VISEME_MOUTH_POSES } from "../../../src/contract/types";
import type { FrontPart, HairSpec, SwaySpec } from "../../../src/contract/types";
import { initialFace } from "../../../src/renderer/rig/face";
import { deformFrontPart, frontPartAlpha } from "../../../src/renderer/rig/front-deform";
import type { FrontFrame } from "../../../src/renderer/rig/front-deform";
import { gridVertices } from "../../../src/renderer/rig/math";
import { buildGridMesh } from "../../../src/renderer/rig/mesh";
import { initialHairState } from "../../../src/renderer/rig/physics";
import type { HairState } from "../../../src/renderer/rig/physics";
import { loadDefaultModel } from "../../helpers/rig-assets";

const rig = loadDefaultModel().front;
const parts = rig.parts;

const STILL: FrontFrame = {
  rig,
  face: initialFace(),
  hair: initialHairState(),
  timeSec: 0,
  breath: 0,
  walkPhase: 0,
  walkAmp: 0,
  tapBounce: 0,
  peek: false,
};

const sprung = (pos: number) => ({ pos, vel: 0 });

const SWUNG_HAIR: HairState = {
  cloth: sprung(0.62),
  ribbon: sprung(-0.74),
  bangsC: sprung(1.3),
  bangsSide: sprung(-1.25),
  sideInner: sprung(0.9),
  sideOuter: sprung(-1.1),
  backMid: sprung(0.8),
  backTip: sprung(-0.95),
  sideHair: sprung(0.7),
  sideSkirt: sprung(-0.55),
};

const SWUNG: FrontFrame = { ...STILL, hair: SWUNG_HAIR };
const WALKING: FrontFrame = { ...SWUNG, timeSec: 2.1, walkPhase: 1.3, walkAmp: 1.3 };

const partOf = (id: string): FrontPart => {
  const part = parts.find((candidate) => candidate.id === id);
  if (!part) throw new Error(`rig.json に ${id} が無い`);
  return part;
};

const swayOf = (part: FrontPart): SwaySpec => {
  if (part.sway === null) throw new Error(`${part.id} に sway が無い`);
  return part.sway;
};

const alphaOf = (part: FrontPart, frame: FrontFrame): number => frontPartAlpha(part, frame);

const alpha = (id: string, frame: FrontFrame): number => alphaOf(partOf(id), frame);

const outputOf = (part: FrontPart, frame: FrontFrame): Float32Array => {
  const { rest } = buildGridMesh(part.bounds, part.meshCols, part.meshRows);
  const out = new Float32Array(rest.length);
  deformFrontPart(part, rest, out, frame);
  return out;
};

const deltasOf = (part: FrontPart, frame: FrontFrame): readonly number[] => {
  const { rest } = buildGridMesh(part.bounds, part.meshCols, part.meshRows);
  return Array.from(outputOf(part, frame), (value, index) => value - (rest[index] ?? 0));
};

const maxAbs = (values: readonly number[]): number => Math.max(...values.map(Math.abs));

const maxDiff = (left: ArrayLike<number>, right: ArrayLike<number>): number =>
  maxAbs(Array.from(left, (value, index) => value - (right[index] ?? Number.NaN)));

describe("正面リグの変形", () => {
  it("tr-front-rest: 頭の向き・瞳・口・髪がすべて 0 なら、描かれる顔のパーツの頂点は元の位置のまま", () => {
    const drawn = parts.filter((part) => part.anchor === "head" && frontPartAlpha(part, STILL) > 0);
    const maxDelta = maxAbs(drawn.flatMap((part) => deltasOf(part, STILL)));

    expect(drawn.length).toBeGreaterThan(0);
    expect(maxDelta).toBeLessThan(1e-6);
  });

  it("tr-front-head-yaw: 頭を右へ向けると、顔のパーツは右へ動き、体のパーツは顔より小さく yaw の 4 分の 1 だけ追う", () => {
    const yaw = 10;
    const turned: FrontFrame = { ...STILL, face: { ...STILL.face, yaw } };
    const meanDx = (id: string): number => {
      const xs = deltasOf(partOf(id), turned).filter((_, index) => index % 2 === 0);
      return xs.reduce((sum, value) => sum + value, 0) / xs.length;
    };
    const faceDx = meanDx("face_base");
    const bodyDx = meanDx("jacket_torso");

    expect([faceDx > 0, faceDx > bodyDx, Number(bodyDx.toFixed(4))]).toEqual([true, true, yaw * 0.25]);
  });

  it("tr-front-side-hair-guard: 横髪は、顔の内側へ向かう駆動では、外側へ向かう同じ大きさの駆動の 2 割未満しか動かない", () => {
    const shiftFor = (drive: number): number =>
      maxAbs(deltasOf(partOf("hair_side_outer_R"), { ...STILL, hair: { ...STILL.hair, sideOuter: { pos: drive, vel: 0 } } }));
    const outwardShift = shiftFor(-1);
    const inwardShift = shiftFor(1);

    expect(inwardShift / outwardShift).toBeLessThan(0.2);
  });

  it("tr-front-parallax: パーツの parallax の x は、根元（v=0）から毛先（v=1）へ直線で変わり、頭を向けた時の追従の深さになる", () => {
    const yaw = 10;
    const turned: FrontFrame = { ...STILL, face: { ...STILL.face, yaw } };
    const part: FrontPart = { ...partOf("hair_side_outer_R"), parallax: { x: [0.1, 0.9], y: [0, 0] } };
    const { rest } = buildGridMesh(part.bounds, part.meshCols, part.meshRows);
    const out = outputOf(part, turned);
    const rowMeanDx = (row: number): number => {
      const dxs = gridVertices(rest, part.meshCols, part.meshRows).flatMap(({ x, v }, index) =>
        v === row ? [(out[index * 2] ?? Number.NaN) - x] : [],
      );
      return dxs.reduce((sum, dx) => sum + dx, 0) / dxs.length;
    };
    const bodyTurn = yaw * 0.25;

    expect([rowMeanDx(0), rowMeanDx(1)]).toEqual([
      expect.closeTo(yaw * 0.72 * 0.1 + bodyTurn, 2),
      expect.closeTo(yaw * 0.72 * 0.9 + bodyTurn, 2),
    ]);
  });

  it("tr-front-blink: まばたきで閉じると、開いた目の組は消えて、閉じた目のパーツが出る", () => {
    const blinking: FrontFrame = { ...STILL, face: { ...STILL.face, eyeROpen: 0, eyeLOpen: 0 } };

    expect([alpha("eye_R_iris", blinking), alpha("eye_R_closed", blinking)]).toEqual([0, 1]);
  });

  it("tr-front-mouth-parts: 口の開きが 0 なら閉じた口だけ、開いていれば開いた口の組だけが出る", () => {
    const mouthAlphas = (mouth: typeof STILL.face.mouth) => {
      const frame: FrontFrame = { ...STILL, face: { ...STILL.face, mouth } };
      return { mouth_closed: alpha("mouth_closed", frame), mouth_lip_open: alpha("mouth_lip_open", frame) };
    };
    const closed = mouthAlphas(VISEME_MOUTH_POSES.rest);
    const open = mouthAlphas(VISEME_MOUTH_POSES.viseme_aa);

    expect([closed, open]).toEqual([
      { mouth_closed: 1, mouth_lip_open: 0 },
      { mouth_closed: 0, mouth_lip_open: 1 },
    ]);
  });

  it("tr-front-peek-alpha: 覗き込みの間は、頭・目・口・掴み手だけが出て、体と腕は消える", () => {
    const peeking: FrontFrame = { ...STILL, peek: true };

    expect([
      alpha("face_base", peeking) > 0,
      alpha("peek_hand_R", peeking) > 0,
      alpha("jacket_torso", peeking),
      alpha("arm_R", peeking),
    ]).toEqual([true, true, 0, 0]);
  });

  it.each([
    { name: "頭", id: "face_base", peek: false },
    { name: "体", id: "jacket_torso", peek: false },
    { name: "目", id: "eye_R_sclera", peek: false },
    { name: "口", id: "mouth_closed", peek: false },
    { name: "掴み手（覗き込み中）", id: "peek_hand_R", peek: true },
  ])("tr-front-visible: visible が false の $name は、ほかの欄に関わらずアルファが 0", ({ id, peek }) => {
    const frame: FrontFrame = { ...STILL, peek };
    const part = partOf(id);

    expect([alphaOf({ ...part, visible: false }, frame), alphaOf(part, frame) > 0]).toEqual([0, true]);
  });

  it("tr-front-peek-visibility: peek が hide・clip・only のパーツは、覗き込みの間は 0・1・1、覗き込み以外では 1・1・0 のアルファ", () => {
    const alphasFor = (peek: boolean): readonly number[] =>
      PEEK_VISIBILITIES.map((visibility) => alphaOf({ ...partOf("face_base"), peek: visibility }, { ...STILL, peek }));

    expect([alphasFor(true), alphasFor(false)]).toEqual([
      [0, 1, 1],
      [1, 1, 0],
    ]);
  });

  it("tr-front-hair-drive: hair の bendSpring が null のパーツは、どのバネの変位でも曲げの角度が 0 で、毛先の掃き（tipSpring）だけで動く", () => {
    const hair: HairSpec = {
      bendSpring: null,
      tipSpring: "bangsC",
      driveLimit: null,
      sideGuard: null,
      bendGain: 0.05,
      bendPow: 1,
      sweepGain: 0.7,
      sweepPow: 1.8,
      liftGain: 0.4,
      liftPow: 1.2,
    };
    const crownCapLike: FrontPart = { ...partOf("hair_crown_cap"), hair };
    const bendRotationOf = (part: FrontPart, spec: HairSpec, frame: FrontFrame): number => {
      const { rest } = buildGridMesh(part.bounds, part.meshCols, part.meshRows);
      const out = outputOf(part, frame);
      const tipDrive = frame.hair.bangsC.pos;
      const residuals = gridVertices(rest, part.meshCols, part.meshRows).map(({ x, y, v }, index) =>
        Math.hypot(
          (out[index * 2] ?? Number.NaN) - (x + tipDrive * v ** spec.sweepPow * spec.sweepGain),
          (out[index * 2 + 1] ?? Number.NaN) - (y - Math.abs(tipDrive) * v ** spec.liftPow * spec.liftGain),
        ),
      );
      return Number(Math.max(...residuals).toFixed(3));
    };
    const bendingHair: HairSpec = { ...hair, bendSpring: "backMid" };
    const bendingPart: FrontPart = { ...crownCapLike, hair: bendingHair };

    expect([bendRotationOf(crownCapLike, hair, SWUNG), bendRotationOf(bendingPart, bendingHair, SWUNG) > 0.1]).toEqual([0, true]);
  });

  it("tr-front-sway: sway の scale が 0 なら揺れは 0、scale が 1 で walkGainX が 0 なら歩行の振幅で x は変わらない", () => {
    const pouch = partOf("hip_pouch_ribbon_L");
    const sway = swayOf(pouch);
    const unswayed: FrontPart = { ...pouch, sway: null };
    const flat: FrontPart = { ...pouch, sway: { ...sway, scale: 0 } };
    const full: FrontPart = { ...pouch, sway: { ...sway, scale: 1, walkGainX: 0 } };
    const stillDelta = Math.max(
      ...[SWUNG, WALKING].map((frame) => maxDiff(outputOf(flat, frame), outputOf(unswayed, frame))),
    );
    const walkDelta = maxDiff(outputOf(full, SWUNG), outputOf(full, WALKING));
    const swayMoves = maxDiff(outputOf(full, SWUNG), outputOf(unswayed, SWUNG)) > 0.1;

    expect([stillDelta, walkDelta, swayMoves]).toEqual([0, 0, true]);
  });

  it("tr-front-new-part: 既定モデルに無い id の body のパーツも、sway を持たせるだけで、同じ欄の既定のパーツと同じに揺れる", () => {
    const pouch = partOf("hip_pouch_ribbon_L");
    const charm: FrontPart = {
      ...pouch,
      id: "charm",
      bounds: { ...pouch.bounds, x: pouch.bounds.x + 64, y: pouch.bounds.y + 128 },
      pivot: [pouch.pivot[0] + 64, pouch.pivot[1] + 128],
    };
    const charmDelta = deltasOf(charm, WALKING);
    const pouchDelta = deltasOf(pouch, WALKING);

    expect([maxDiff(charmDelta, pouchDelta) < 1e-3, maxAbs(pouchDelta) > 0.1]).toEqual([true, true]);
  });
});
