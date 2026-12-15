import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PEEK_HAND_PARTS } from "../../../src/contract/types";
import type { RigPartSpec } from "../../../src/contract/types";
import { hitRect, stageTransform } from "../../../src/renderer/rig/framing";
import { deformFrontPart, frontPartAlpha } from "../../../src/renderer/rig/front-deform";
import type { FrontFrame } from "../../../src/renderer/rig/front-deform";
import { buildGridMesh } from "../../../src/renderer/rig/mesh";
import { deformSidePart, sidePartAlpha } from "../../../src/renderer/rig/side-deform";
import type { SideFrame } from "../../../src/renderer/rig/side-deform";
import { loadFrontRig, loadSideRig } from "../../helpers/rig-assets";
import { FRAMING_CASES, FRONT_FRAMES, SIDE_FRAMES } from "./frames";
import type { GoldenFramingCase, GoldenFrontFrame, GoldenSideFrame } from "./frames";

const RIG_GOLDEN = { baseCommit: "37b9858", roundDigits: 4 } as const;
const OUTPUT_FILE = fileURLToPath(new URL("./violet-gothic.json", import.meta.url));
const MIN_VISIBLE_ALPHA = 0.005;
const ROUND_SCALE = 10 ** RIG_GOLDEN.roundDigits;

type PartValues = { readonly id: string; readonly alpha: number; readonly positions?: readonly number[] };
type PoseValues = { readonly name: string; readonly parts: readonly PartValues[] };
type Bounds = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
type FramingValues = {
  readonly name: string;
  readonly transform: {
    readonly scale: number;
    readonly pivot: readonly [number, number];
    readonly anchor: readonly [number, number];
    readonly rotationRad: number;
    readonly flipX: number;
  };
  readonly hit: Bounds | null;
};
type Golden = {
  readonly baseCommit: string;
  readonly front: readonly PoseValues[];
  readonly side: readonly PoseValues[];
  readonly framing: readonly FramingValues[];
};

const round = (value: number): number => Math.round(value * ROUND_SCALE) / ROUND_SCALE;

const roundAll = (values: Float32Array): readonly number[] => Array.from(values, round);

const frontRig = loadFrontRig();
const sideRig = loadSideRig();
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

const captureFront = (golden: GoldenFrontFrame): PoseValues => {
  const frame = frontFrameOf(golden);
  return {
    name: golden.name,
    parts: frontParts.map((part) => {
      const { rest } = buildGridMesh(part.bounds, part.meshCols, part.meshRows);
      const out = new Float32Array(rest.length);
      deformFrontPart(part, rest, out, frame);
      return { id: part.id, alpha: round(frontPartAlpha(part, frame)), positions: roundAll(out) };
    }),
  };
};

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

const captureSide = (golden: GoldenSideFrame): PoseValues => {
  const frame = sideFrameOf(golden);
  return {
    name: golden.name,
    parts: sideRig.parts.map((part) => {
      const alpha = sidePartAlpha(part, frame);
      if (alpha <= MIN_VISIBLE_ALPHA) return { id: part.id, alpha: round(alpha) };
      const { rest } = buildGridMesh(part.bounds, part.meshCols, part.meshRows);
      const out = new Float32Array(rest.length);
      deformSidePart(part, sideRig, rest, out, frame);
      return { id: part.id, alpha: round(alpha), positions: roundAll(out) };
    }),
  };
};

const captureFraming = ({ name, pose, framing, view }: GoldenFramingCase): FramingValues => {
  const transform = stageTransform(
    pose,
    framing,
    { width: view.width, height: view.height, bottomInset: view.bottomInset },
    { front: frontRig, side: sideRig },
  );
  const hit = hitRect(pose, framing, transform);
  return {
    name,
    transform: {
      scale: round(transform.scale),
      pivot: [round(transform.pivot[0]), round(transform.pivot[1])],
      anchor: [round(transform.anchor[0]), round(transform.anchor[1])],
      rotationRad: round(transform.rotationRad),
      flipX: transform.flipX,
    },
    hit: hit === null ? null : { x: round(hit.x), y: round(hit.y), w: round(hit.w), h: round(hit.h) },
  };
};

const poseText = (pose: PoseValues): string =>
  `    {"name":${JSON.stringify(pose.name)},"parts":[\n${pose.parts.map((part) => `      ${JSON.stringify(part)}`).join(",\n")}\n    ]}`;

const listText = <T>(items: readonly T[], text: (item: T) => string): string => `[\n${items.map(text).join(",\n")}\n  ]`;

const goldenText = (golden: Golden): string =>
  [
    "{",
    `  "baseCommit": ${JSON.stringify(golden.baseCommit)},`,
    `  "front": ${listText(golden.front, poseText)},`,
    `  "side": ${listText(golden.side, poseText)},`,
    `  "framing": ${listText(golden.framing, (framingCase) => `    ${JSON.stringify(framingCase)}`)}`,
    "}",
    "",
  ].join("\n");

writeFileSync(
  OUTPUT_FILE,
  goldenText({
    baseCommit: RIG_GOLDEN.baseCommit,
    front: FRONT_FRAMES.map(captureFront),
    side: SIDE_FRAMES.map(captureSide),
    framing: FRAMING_CASES.map(captureFraming),
  }),
);
