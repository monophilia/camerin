import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { PEEK_HAND_PARTS } from "../../../src/contract/types";
import type { RigPartSpec } from "../../../src/contract/types";
import { deformFrontPart, frontPartAlpha } from "../../../src/renderer/rig/front-deform";
import type { FrontFrame } from "../../../src/renderer/rig/front-deform";
import { buildGridMesh } from "../../../src/renderer/rig/mesh";
import { deformSidePart, sidePartAlpha } from "../../../src/renderer/rig/side-deform";
import type { SideFrame } from "../../../src/renderer/rig/side-deform";
import { FRONT_FRAMES, SIDE_FRAMES } from "../../fixtures/rig-golden/frames";
import type { GoldenFrontFrame, GoldenSideFrame } from "../../fixtures/rig-golden/frames";
import { loadFrontRig, loadSideRig } from "../../helpers/rig-assets";

const RIG_GOLDEN = {
  file: fileURLToPath(new URL("../../fixtures/rig-golden/violet-gothic.json", import.meta.url)),
  baseCommit: "37b9858",
  tolerance: 0.001,
} as const;

const MIN_VISIBLE_ALPHA = 0.005;

const partSchema = z.object({ id: z.string(), alpha: z.number(), positions: z.array(z.number()).optional() });
const poseSchema = z.object({ name: z.string(), parts: z.array(partSchema) });
const goldenSchema = z.object({ baseCommit: z.string(), front: z.array(poseSchema), side: z.array(poseSchema) });

type PartValues = z.infer<typeof partSchema>;
type PoseValues = z.infer<typeof poseSchema>;

const loadGolden = () => goldenSchema.parse(JSON.parse(readFileSync(RIG_GOLDEN.file, "utf8")));

type Worst = { readonly delta: number; readonly pose: string; readonly id: string };

const isWorse = (candidate: number, current: number): boolean => candidate > current || Number.isNaN(candidate);

const numbersDelta = (expected: readonly number[], actual: readonly number[]): number =>
  expected.length === actual.length
    ? expected.reduce((worst, value, index) => Math.max(worst, Math.abs(value - (actual[index] ?? Number.NaN))), 0)
    : Number.POSITIVE_INFINITY;

const partDelta = (expected: PartValues, actual: PartValues): number => {
  const alphaDelta = Math.abs(expected.alpha - actual.alpha);
  if (expected.positions === undefined || actual.positions === undefined) {
    return expected.positions === actual.positions ? alphaDelta : Number.POSITIVE_INFINITY;
  }
  return Math.max(alphaDelta, numbersDelta(expected.positions, actual.positions));
};

const idsOf = (pose: PoseValues): readonly string[] => pose.parts.map(({ id }) => id).sort();

const worstOfPose = (expected: PoseValues, actual: PoseValues): Worst => {
  const actualById = new Map(actual.parts.map((part) => [part.id, part]));
  return expected.parts.reduce<Worst>(
    (worst, part) => {
      const counterpart = actualById.get(part.id);
      const delta = counterpart === undefined ? Number.POSITIVE_INFINITY : partDelta(part, counterpart);
      return isWorse(delta, worst.delta) ? { delta, pose: expected.name, id: part.id } : worst;
    },
    { delta: 0, pose: expected.name, id: "" },
  );
};

const worstOfPoses = (expected: readonly PoseValues[], actual: readonly PoseValues[]): Worst =>
  expected.reduce<Worst>(
    (worst, pose, index) => {
      const candidate = worstOfPose(pose, actual[index] ?? { name: pose.name, parts: [] });
      return isWorse(candidate.delta, worst.delta) ? candidate : worst;
    },
    { delta: 0, pose: "", id: "" },
  );

const frontRig = loadFrontRig();
const frontParts: readonly RigPartSpec[] = [...frontRig.parts, ...PEEK_HAND_PARTS];

const frontFrameOf = (golden: GoldenFrontFrame): FrontFrame => ({
  rig: frontRig,
  face: golden.face,
  hair: golden.hair,
  timeSec: golden.timeSec,
  breath: golden.breath,
  walkPhase: golden.walkPhase,
  walkAmp: golden.walkAmp,
  tapBounce: golden.tapBounce,
  peek: golden.peek,
});

const frontPoseOf = (golden: GoldenFrontFrame): PoseValues => {
  const frame = frontFrameOf(golden);
  return {
    name: golden.name,
    parts: frontParts.map((part) => {
      const { rest } = buildGridMesh(part.bounds, part.meshCols, part.meshRows);
      const out = new Float32Array(rest.length);
      deformFrontPart(part, rest, out, frame);
      return { id: part.id, alpha: frontPartAlpha(part, frame), positions: Array.from(out) };
    }),
  };
};

const sideRig = loadSideRig();

const sideFrameOf = (golden: GoldenSideFrame): SideFrame => ({
  timeSec: golden.timeSec,
  breath: golden.breath,
  walkPhase: golden.walkPhase,
  walkAmp: golden.walkAmp,
  isRun: golden.isRun,
  velAbs: golden.velAbs,
  hair: golden.hair,
  eyeOpen: golden.eyeOpen,
  mouthOpenY: golden.mouthOpenY,
  left: golden.left,
});

const sidePoseOf = (golden: GoldenSideFrame): PoseValues => {
  const frame = sideFrameOf(golden);
  return {
    name: golden.name,
    parts: sideRig.parts.map((part) => {
      const alpha = sidePartAlpha(part, frame);
      if (alpha <= MIN_VISIBLE_ALPHA) return { id: part.id, alpha };
      const { rest } = buildGridMesh(part.bounds, part.meshCols, part.meshRows);
      const out = new Float32Array(rest.length);
      deformSidePart(part, sideRig, rest, out, frame);
      return { id: part.id, alpha, positions: Array.from(out) };
    }),
  };
};

describe("基準値との比べ（正面・横向きの変形とアルファ）", () => {
  it("tr-golden-front: 正面 12 姿勢で、パーツの id の集合が基準値と同じで、アルファと頂点のどの数も基準値との差が許す範囲に収まる", () => {
    const golden = loadGolden();
    const actual = FRONT_FRAMES.map(frontPoseOf);

    expect(golden.baseCommit).toBe(RIG_GOLDEN.baseCommit);
    expect(golden.front.map(({ name }) => name)).toEqual(actual.map(({ name }) => name));
    expect(golden.front.map(idsOf)).toEqual(actual.map(idsOf));
    const worstFront = worstOfPoses(golden.front, actual);
    expect(worstFront.delta, `最大の差: 姿勢 ${worstFront.pose} のパーツ ${worstFront.id}`).toBeLessThanOrEqual(
      RIG_GOLDEN.tolerance,
    );
  });

  it("tr-golden-side: 横向き 5 姿勢で、パーツの id の集合が基準値と同じで、アルファと頂点（アルファが 0.005 を超えるパーツ）のどの数も基準値との差が許す範囲に収まる", () => {
    const golden = loadGolden();
    const actual = SIDE_FRAMES.map(sidePoseOf);

    expect(golden.baseCommit).toBe(RIG_GOLDEN.baseCommit);
    expect(golden.side.map(({ name }) => name)).toEqual(actual.map(({ name }) => name));
    expect(golden.side.map(idsOf)).toEqual(actual.map(idsOf));
    const worstSide = worstOfPoses(golden.side, actual);
    expect(worstSide.delta, `最大の差: 姿勢 ${worstSide.pose} のパーツ ${worstSide.id}`).toBeLessThanOrEqual(
      RIG_GOLDEN.tolerance,
    );
  });
});
