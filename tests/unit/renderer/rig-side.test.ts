import { describe, expect, it } from "vitest";
import { SIDE_HAIR_BEND, SIDE_HAIR_ROLES } from "../../../src/contract/types";
import type { SideBendSpec, SideHairRole, SidePart, SideRigJson } from "../../../src/contract/types";
import { buildGridMesh } from "../../../src/renderer/rig/mesh";
import { initialHairState } from "../../../src/renderer/rig/physics";
import { deformSidePart, sidePartAlpha } from "../../../src/renderer/rig/side-deform";
import type { SideFrame } from "../../../src/renderer/rig/side-deform";
import { isSideRigJson } from "../../../src/shared/guards/rig";
import { loadDefaultModelJson, resolveModelJson } from "../../helpers/rig-assets";

const modelJson = loadDefaultModelJson();
const rig = resolveModelJson(modelJson).side;

const STILL: SideFrame = {
  timeSec: 0,
  breath: 0.5,
  walkPhase: 0,
  walkAmp: 0,
  isRun: false,
  velAbs: 0,
  hair: initialHairState(),
  eyeOpen: 1,
  mouthOpenY: 0,
  left: false,
};

const partOf = (id: string): SidePart => {
  const part = rig.parts.find((candidate) => candidate.id === id);
  if (!part) throw new Error(`side_rig.json に ${id} が無い`);
  return part;
};

const deltasOf = (part: SidePart, frame: SideFrame): readonly (readonly [number, number])[] => {
  const { rest } = buildGridMesh(part.bounds, part.meshCols, part.meshRows);
  const out = new Float32Array(rest.length);
  deformSidePart(part, rig, rest, out, frame);
  return Array.from({ length: rest.length / 2 }, (_, index) => [
    (out[index * 2] ?? 0) - (rest[index * 2] ?? 0),
    (out[index * 2 + 1] ?? 0) - (rest[index * 2 + 1] ?? 0),
  ]);
};

const bottomCenterDx = (part: SidePart, frame: SideFrame): number => {
  const bottomCenterIndex = part.meshRows * (part.meshCols + 1) + Math.floor(part.meshCols / 2);
  return deltasOf(part, frame)[bottomCenterIndex]?.[0] ?? Number.NaN;
};

const footDx = (id: string, frame: SideFrame): number => bottomCenterDx(partOf(id), frame);

const maxAbs = (values: readonly number[]): number => Math.max(...values.map(Math.abs));

const sideWithoutBend = (): SideRigJson => {
  const stripped = JSON.parse(JSON.stringify(modelJson.side), (key, value) => (key === "bend" ? undefined : value));
  if (!isSideRigJson(stripped)) throw new Error("bend を省いた side_rig が SideRigJson の形でない");
  return stripped;
};

const bendOf = (part: SidePart): SideBendSpec => {
  if (part.bend === null) throw new Error(`${part.id} に bend が無い`);
  return part.bend;
};

describe("横向きリグの変形", () => {
  it("tr-side-stride: 歩きの位相を進めると、手前と奥の脚が逆の向きに振れ、走りは歩きより大きく振れる", () => {
    const walking: SideFrame = { ...STILL, walkAmp: 1, walkPhase: Math.PI / 2 };
    const running: SideFrame = { ...walking, isRun: true };
    const nearThigh = footDx("side_thigh_near", walking);
    const farThigh = footDx("side_thigh_far", walking);
    const walkSwing = Math.abs(nearThigh);
    const runSwing = Math.abs(footDx("side_thigh_near", running));

    expect([Math.sign(nearThigh) === -Math.sign(farThigh), runSwing > walkSwing]).toEqual([true, true]);
  });

  it("tr-side-still: 歩行の振幅が 0 なら、脚の頂点は元の位置のまま、腕は回らず全頂点が同じだけ動く", () => {
    const legs = ["side_thigh_far", "side_thigh_near", "side_shin_far", "side_shin_near"].flatMap((id) =>
      deltasOf(partOf(id), STILL).flat(),
    );
    const maxDelta = maxAbs(legs);
    const armSpread = ["side_arm_far", "side_arm_near"].map((id) => {
      const deltas = deltasOf(partOf(id), STILL);
      const [firstX, firstY] = deltas[0] ?? [Number.NaN, Number.NaN];
      return maxAbs(deltas.flatMap(([dx, dy]) => [dx - firstX, dy - firstY]));
    });

    expect(maxDelta).toBeLessThan(1e-6);
    expect(Math.max(...armSpread)).toBeLessThan(1e-3);
  });

  it("tr-side-left-only: ガーターと腰の鎖は、左向きの時だけ出る", () => {
    const alphasFor = (left: boolean) =>
      ["side_garter", "side_hip_chain"].map((id) => sidePartAlpha(partOf(id), { ...STILL, left }));

    expect([alphasFor(false), alphasFor(true)]).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it.each(SIDE_HAIR_ROLES)(
    "tr-side-bend: %s は、bend を省くと SIDE_HAIR_BEND の値で曲がり、swayGain を 2 倍にすると横の速さ 0 で毛先の x の動きが 2 倍",
    (role: SideHairRole) => {
      const frame: SideFrame = { ...STILL, hair: { ...STILL.hair, sideHair: { pos: 1, vel: 0 } } };
      const defaulted = resolveModelJson({ ...modelJson, side: sideWithoutBend() }).side;
      const defaultPart = defaulted.parts.find((part) => part.role === role);
      if (!defaultPart) throw new Error(`side_rig.json に role ${role} が無い`);
      const bend = bendOf(defaultPart);
      const doubledPart: SidePart = { ...defaultPart, bend: { ...bend, swayGain: bend.swayGain * 2 } };
      const defaultTipDx = bottomCenterDx(defaultPart, frame);
      const doubledTipDx = bottomCenterDx(doubledPart, frame);

      expect(defaultTipDx).toBeCloseTo(SIDE_HAIR_BEND[role].swayGain, 2);
      expect(doubledTipDx).toBeCloseTo(defaultTipDx * 2, 2);
    },
  );

  it.each(["side_torso", "side_garter"])(
    "tr-side-visibility: visible が false の %s は、右向きでも左向きでもアルファが 0",
    (id) => {
      const part = partOf(id);
      const hidden: SidePart = { ...part, visible: false };

      expect([
        sidePartAlpha(hidden, { ...STILL, left: false }),
        sidePartAlpha(hidden, { ...STILL, left: true }),
        sidePartAlpha(part, { ...STILL, left: true }),
      ]).toEqual([0, 0, 1]);
    },
  );
});
