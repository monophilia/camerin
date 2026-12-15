import { describe, expect, it } from "vitest";
import type { SidePartSpec } from "../../../src/contract/types";
import { buildGridMesh } from "../../../src/renderer/rig/mesh";
import { initialHairState } from "../../../src/renderer/rig/physics";
import { deformSidePart, sidePartAlpha } from "../../../src/renderer/rig/side-deform";
import type { SideFrame } from "../../../src/renderer/rig/side-deform";
import { loadSideRig } from "../../helpers/rig-assets";

const rig = loadSideRig();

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

const partOf = (id: string): SidePartSpec => {
  const part = rig.parts.find((candidate) => candidate.id === id);
  if (!part) throw new Error(`side_rig.json に ${id} が無い`);
  return part;
};

const deltasOf = (part: SidePartSpec, frame: SideFrame): readonly (readonly [number, number])[] => {
  const { rest } = buildGridMesh(part.bounds, part.meshCols, part.meshRows);
  const out = new Float32Array(rest.length);
  deformSidePart(part, rig, rest, out, frame);
  return Array.from({ length: rest.length / 2 }, (_, index) => [
    (out[index * 2] ?? 0) - (rest[index * 2] ?? 0),
    (out[index * 2 + 1] ?? 0) - (rest[index * 2 + 1] ?? 0),
  ]);
};

const footDx = (id: string, frame: SideFrame): number => {
  const part = partOf(id);
  const footIndex = part.meshRows * (part.meshCols + 1) + Math.floor(part.meshCols / 2);
  return deltasOf(part, frame)[footIndex]?.[0] ?? Number.NaN;
};

const maxAbs = (values: readonly number[]): number => Math.max(...values.map(Math.abs));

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
});
