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

const deformedVerticesOf = (part: SidePart, frame: SideFrame): readonly (readonly [number, number])[] => {
  const { rest } = buildGridMesh(part.bounds, part.meshCols, part.meshRows);
  const out = new Float32Array(rest.length);
  deformSidePart(part, rig, rest, out, frame);
  return Array.from({ length: rest.length / 2 }, (_, index) => [out[index * 2] ?? 0, out[index * 2 + 1] ?? 0]);
};

const centerPointAtRow = (part: SidePart, frame: SideFrame, row: number): readonly [number, number] => {
  const index = row * (part.meshCols + 1) + Math.floor(part.meshCols / 2);
  return deformedVerticesOf(part, frame)[index] ?? [Number.NaN, Number.NaN];
};

const segmentAngle = (from: readonly [number, number], to: readonly [number, number]): number =>
  Math.atan2(-(to[0] - from[0]), to[1] - from[1]);

const distanceBetween = (a: readonly [number, number], b: readonly [number, number]): number =>
  Math.hypot(b[0] - a[0], b[1] - a[1]);

const armElbowFlexAngle = (part: SidePart, frame: SideFrame): number => {
  const upperAngle = segmentAngle(centerPointAtRow(part, frame, 1), centerPointAtRow(part, frame, 5));
  const forearmAngle = segmentAngle(centerPointAtRow(part, frame, 7), centerPointAtRow(part, frame, part.meshRows));
  return forearmAngle - upperAngle;
};

const kneeBendAngleAt = (frame: SideFrame): number => {
  const thigh = partOf("side_thigh_near");
  const shin = partOf("side_shin_near");
  const thighAngle = segmentAngle(centerPointAtRow(thigh, frame, 1), centerPointAtRow(thigh, frame, thigh.meshRows - 1));
  const shinAngle = segmentAngle(centerPointAtRow(shin, frame, 1), centerPointAtRow(shin, frame, shin.meshRows - 1));
  return shinAngle - thighAngle;
};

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

  it("tr-side-arm-elbow: 腕を前方へ振り出す時に肘が前方（負角）へ大きく曲がり、後引き時より屈曲が大きく、前腕長と肘の結合が保たれる", () => {
    const arm = partOf("side_arm_near");
    const forwardFrame: SideFrame = { ...STILL, breath: 0, walkAmp: 1, walkPhase: Math.PI / 2 };
    const backwardFrame: SideFrame = { ...STILL, breath: 0, walkAmp: 1, walkPhase: (3 * Math.PI) / 2 };
    const forwardFlex = armElbowFlexAngle(arm, forwardFrame);
    const backwardFlex = armElbowFlexAngle(arm, backwardFrame);
    const restForearmLen = distanceBetween(centerPointAtRow(arm, STILL, 7), centerPointAtRow(arm, STILL, arm.meshRows));
    const forwardForearmLen = distanceBetween(
      centerPointAtRow(arm, forwardFrame, 7),
      centerPointAtRow(arm, forwardFrame, arm.meshRows),
    );
    const restElbowSpan = distanceBetween(centerPointAtRow(arm, STILL, 5), centerPointAtRow(arm, STILL, 7));
    const forwardElbowSpan = distanceBetween(
      centerPointAtRow(arm, forwardFrame, 5),
      centerPointAtRow(arm, forwardFrame, 7),
    );

    expect(forwardFlex).toBeLessThan(-0.12);
    expect(backwardFlex).toBeLessThanOrEqual(0.01);
    expect(Math.abs(forwardFlex)).toBeGreaterThan(Math.abs(backwardFlex) * 1.8);
    expect(Math.abs(forwardForearmLen - restForearmLen)).toBeLessThan(0.5);
    expect(Math.abs(forwardElbowSpan - restElbowSpan)).toBeLessThan(3.0);
  });

  it("tr-side-knee-curve: 膝屈曲は全位相で非負であり、遊脚期にピーク屈曲を持ち、接地直後に立脚終盤より大きいクッション屈曲がある", () => {
    const samples = Array.from({ length: 32 }, (_, index) => {
      const phase = (index / 32) * Math.PI * 2;
      const frame: SideFrame = { ...STILL, breath: 0, walkAmp: 1, walkPhase: phase };
      return { phase, bend: kneeBendAngleAt(frame) };
    });
    const minBend = Math.min(...samples.map(({ bend }) => bend));
    const swingPeak = Math.max(
      ...samples.filter(({ phase }) => phase > Math.PI / 2 && phase < (3 * Math.PI) / 2).map(({ bend }) => bend),
    );
    const stancePeak = Math.max(
      ...samples.filter(({ phase }) => phase <= Math.PI / 2 || phase >= (3 * Math.PI) / 2).map(({ bend }) => bend),
    );
    const cushionBend = kneeBendAngleAt({ ...STILL, breath: 0, walkAmp: 1, walkPhase: 1.75 * Math.PI });
    const pushOffPrepBend = kneeBendAngleAt({ ...STILL, breath: 0, walkAmp: 1, walkPhase: 0.25 * Math.PI });

    expect(minBend).toBeGreaterThanOrEqual(-1e-6);
    expect(swingPeak).toBeGreaterThan(0.35);
    expect(swingPeak).toBeGreaterThan(stancePeak * 2.5);
    expect(cushionBend).toBeGreaterThan(pushOffPrepBend + 0.02);
  });

  it("tr-side-walk-bob: 歩行時は 2*walkPhase 周期の上下動が胴体・脚・頭に一貫して乗り、走行時は通常歩行より振幅が大きく、膝関節が分離しない", () => {
    const phases = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2] as const;
    const torso = partOf("side_torso");
    const thigh = partOf("side_thigh_near");
    const shin = partOf("side_shin_near");
    const head = partOf("side_head_face");
    const walkFrameAt = (walkPhase: number, isRun = false): SideFrame => ({
      ...STILL,
      breath: 0,
      walkAmp: 1,
      walkPhase,
      isRun,
    });
    const torsoYs = phases.map((phase) => centerPointAtRow(torso, walkFrameAt(phase), torso.meshRows)[1]);
    const headYs = phases.map((phase) => centerPointAtRow(head, walkFrameAt(phase), 0)[1]);
    const thighYs = phases.map((phase) => centerPointAtRow(thigh, walkFrameAt(phase), 0)[1]);
    const walkBobAmp = ((torsoYs[1] ?? 0) - (torsoYs[0] ?? 0)) / 2;
    const runBobAmp =
      (centerPointAtRow(torso, walkFrameAt(Math.PI / 2, true), torso.meshRows)[1] -
        centerPointAtRow(torso, walkFrameAt(0, true), torso.meshRows)[1]) /
      2;
    const restKneeGap = distanceBetween(
      centerPointAtRow(thigh, STILL, thigh.meshRows),
      centerPointAtRow(shin, STILL, 0),
    );
    const walkKneeGap = distanceBetween(
      centerPointAtRow(thigh, walkFrameAt(Math.PI / 2), thigh.meshRows),
      centerPointAtRow(shin, walkFrameAt(Math.PI / 2), 0),
    );

    expect(torsoYs[0]).toBeCloseTo(torsoYs[2] ?? Number.NaN, 3);
    expect(torsoYs[1]).toBeCloseTo(torsoYs[3] ?? Number.NaN, 3);
    expect(torsoYs[1]).toBeGreaterThan(torsoYs[0] ?? Number.NaN);
    expect(headYs[1]).toBeGreaterThan(headYs[0] ?? Number.NaN);
    expect(thighYs[1]).toBeGreaterThan(thighYs[0] ?? Number.NaN);
    expect(walkBobAmp).toBeGreaterThanOrEqual(2.5);
    expect(walkBobAmp).toBeLessThanOrEqual(3.5);
    expect(runBobAmp).toBeGreaterThanOrEqual(5.0);
    expect(runBobAmp).toBeLessThanOrEqual(6.5);
    expect(Math.abs(walkKneeGap - restKneeGap)).toBeLessThan(1.5);
  });
});
