import { describe, expect, it } from "vitest";
import { PEEK_HAND_PARTS, RIG_PART_SETS, VISEME_MOUTH_POSES } from "../../../src/contract/types";
import type { RigPartSpec } from "../../../src/contract/types";
import { initialFace } from "../../../src/renderer/rig/face";
import { deformFrontPart, frontPartAlpha, headParallaxDepthAt } from "../../../src/renderer/rig/front-deform";
import type { FrontFrame } from "../../../src/renderer/rig/front-deform";
import { buildGridMesh } from "../../../src/renderer/rig/mesh";
import { initialHairState } from "../../../src/renderer/rig/physics";
import { loadFrontRig } from "../../helpers/rig-assets";

const rig = loadFrontRig();
const parts: readonly RigPartSpec[] = [...rig.parts, ...PEEK_HAND_PARTS];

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

const FACE_PART_IDS: ReadonlySet<string> = new Set([
  ...RIG_PART_SETS.head,
  ...RIG_PART_SETS.eyeR,
  ...RIG_PART_SETS.eyeL,
  ...RIG_PART_SETS.mouth,
]);

const partOf = (id: string): RigPartSpec => {
  const part = parts.find((candidate) => candidate.id === id);
  if (!part) throw new Error(`rig.json に ${id} が無い`);
  return part;
};

const alpha = (id: string, frame: FrontFrame): number => frontPartAlpha(partOf(id), frame);

const deltasOf = (part: RigPartSpec, frame: FrontFrame): readonly number[] => {
  const { rest } = buildGridMesh(part.bounds, part.meshCols, part.meshRows);
  const out = new Float32Array(rest.length);
  deformFrontPart(part, rest, out, frame);
  return Array.from(out, (value, index) => value - (rest[index] ?? 0));
};

const maxAbs = (values: readonly number[]): number => Math.max(...values.map(Math.abs));

describe("正面リグの変形", () => {
  it("tr-front-rest: 頭の向き・瞳・口・髪がすべて 0 なら、描かれる顔のパーツの頂点は元の位置のまま", () => {
    const drawn = parts.filter((part) => FACE_PART_IDS.has(part.id) && frontPartAlpha(part, STILL) > 0);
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

  it("tr-front-outer-depth: 外側の房は、頭を向けた時に、毛先が根元より大きく追従する（奥行き 0.20 → 0.54）", () => {
    expect([headParallaxDepthAt("hair_side_outer_R", 0)[0], headParallaxDepthAt("hair_side_outer_R", 1)[0]]).toEqual([
      0.2, 0.54,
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
});
