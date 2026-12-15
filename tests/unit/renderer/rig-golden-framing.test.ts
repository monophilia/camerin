import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { hitRect, stageTransform } from "../../../src/renderer/rig/framing";
import { FRAMING_CASES } from "../../fixtures/rig-golden/frames";
import type { GoldenFramingCase } from "../../fixtures/rig-golden/frames";
import { loadFrontRig, loadSideRig } from "../../helpers/rig-assets";

const RIG_GOLDEN = {
  file: fileURLToPath(new URL("../../fixtures/rig-golden/violet-gothic.json", import.meta.url)),
  baseCommit: "37b9858",
  tolerance: 0.001,
} as const;

const pairSchema = z.tuple([z.number(), z.number()]);
const boundsSchema = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
const framingSchema = z.object({
  name: z.string(),
  transform: z.object({
    scale: z.number(),
    pivot: pairSchema,
    anchor: pairSchema,
    rotationRad: z.number(),
    flipX: z.number(),
  }),
  hit: boundsSchema.nullable(),
});
const goldenSchema = z.object({ baseCommit: z.string(), framing: z.array(framingSchema) });

type FramingValues = z.infer<typeof framingSchema>;
type Entry = readonly [label: string, value: number];

const loadGolden = () => goldenSchema.parse(JSON.parse(readFileSync(RIG_GOLDEN.file, "utf8")));

type Worst = { readonly delta: number; readonly name: string; readonly label: string };

const isWorse = (candidate: number, current: number): boolean => candidate > current || Number.isNaN(candidate);

const hitEntries = (hit: FramingValues["hit"]): readonly Entry[] =>
  hit === null
    ? []
    : [
        ["hit.x", hit.x],
        ["hit.y", hit.y],
        ["hit.w", hit.w],
        ["hit.h", hit.h],
      ];

const entriesOf = ({ transform, hit }: FramingValues): readonly Entry[] => [
  ["scale", transform.scale],
  ["pivot.x", transform.pivot[0]],
  ["pivot.y", transform.pivot[1]],
  ["anchor.x", transform.anchor[0]],
  ["anchor.y", transform.anchor[1]],
  ["rotationRad", transform.rotationRad],
  ["flipX", transform.flipX],
  ...hitEntries(hit),
];

const labelsOf = (values: FramingValues): readonly string[] => entriesOf(values).map(([label]) => label);

const worstOfCase = (expected: FramingValues, actual: FramingValues): Worst => {
  const actualEntries = entriesOf(actual);
  return entriesOf(expected).reduce<Worst>(
    (worst, [label, value], index) => {
      const delta = Math.abs(value - (actualEntries[index]?.[1] ?? Number.NaN));
      return isWorse(delta, worst.delta) ? { delta, name: expected.name, label } : worst;
    },
    { delta: 0, name: expected.name, label: "" },
  );
};

const worstOfCases = (expected: readonly FramingValues[], actual: readonly FramingValues[]): Worst =>
  expected.reduce<Worst>(
    (worst, framingCase, index) => {
      const counterpart = actual[index];
      const candidate =
        counterpart === undefined
          ? { delta: Number.POSITIVE_INFINITY, name: framingCase.name, label: "" }
          : worstOfCase(framingCase, counterpart);
      return isWorse(candidate.delta, worst.delta) ? candidate : worst;
    },
    { delta: 0, name: "", label: "" },
  );

const rigs = { front: loadFrontRig(), side: loadSideRig() };

const framingOf = ({ name, pose, framing, view }: GoldenFramingCase): FramingValues => {
  const stageView = { width: view.width, height: view.height, bottomInset: view.bottomInset };
  const transform = stageTransform(pose, framing, stageView, rigs);
  return {
    name,
    transform: {
      scale: transform.scale,
      pivot: [transform.pivot[0], transform.pivot[1]],
      anchor: [transform.anchor[0], transform.anchor[1]],
      rotationRad: transform.rotationRad,
      flipX: transform.flipX,
    },
    hit: hitRect(pose, framing, transform),
  };
};

describe("基準値との比べ（画角）", () => {
  it("tr-golden-framing: 画角 7 件で、stageTransform の scale・pivot・anchor・rotationRad・flipX と hitRect の x・y・w・h のどの数も基準値との差が許す範囲に収まる", () => {
    const golden = loadGolden();
    const actual = FRAMING_CASES.map(framingOf);

    expect(golden.baseCommit).toBe(RIG_GOLDEN.baseCommit);
    expect(golden.framing.map(({ name }) => name)).toEqual(actual.map(({ name }) => name));
    expect(golden.framing.map(labelsOf)).toEqual(actual.map(labelsOf));
    const worstFraming = worstOfCases(golden.framing, actual);
    expect(worstFraming.delta, `最大の差: 入力 ${worstFraming.name} の ${worstFraming.label}`).toBeLessThanOrEqual(
      RIG_GOLDEN.tolerance,
    );
  });
});
