import { describe, expect, it } from "vitest";
import { DEFAULT_ROOM_LAYOUT, PLANNER } from "../../../src/contract/types";
import type { ActionStep, Grid, Plan, PlanContext, Pose } from "../../../src/contract/types";
import { nextPlan, returnGreetPlan } from "../../../src/renderer/character/planner";
import { buildGrid, cellOf } from "../../../src/renderer/navigation/grid";
import { createRng } from "../../../src/shared/rng";

const layout = DEFAULT_ROOM_LAYOUT;

const context: PlanContext = {
  layout,
  grid: buildGrid(layout),
  aspect: 1.6,
  pose: layout.frontSpot,
  posture: "standing",
  lastAutonomous: null,
};

const seedsUpTo = (last: number): readonly number[] => Array.from({ length: last }, (_, index) => index + 1);

const SEEDS = seedsUpTo(30);

const SEARCH_SEEDS = seedsUpTo(60);

const wallAround = (grid: Grid, pose: Pose): Grid => {
  const home = cellOf(grid, pose);
  return {
    ...grid,
    blocked: grid.blocked.map((blocked, index) => {
      const colGap = Math.abs((index % grid.cols) - home.col);
      const rowGap = Math.abs(Math.floor(index / grid.cols) - home.row);
      return blocked || Math.max(colGap, rowGap) === 1;
    }),
  };
};

const walledContext: PlanContext = { ...context, grid: wallAround(context.grid, context.pose) };

const plans = (rng: () => number, count: number): readonly Plan[] =>
  Array.from({ length: count }, () => nextPlan(context, rng));

const plansBySeed = (from: PlanContext, seeds: readonly number[] = SEEDS): readonly Plan[] =>
  seeds.map((seed) => nextPlan(from, createRng(seed)));

const label = (step: ActionStep): string => {
  switch (step.kind) {
    case "move":
    case "face":
      return step.kind;
    case "clip":
      return step.nodeClip === null ? `clip:${step.clip}` : `clip:${step.clip}+${step.nodeClip.clip}`;
    case "hold":
      return `hold:${step.clip}`;
    case "speak":
      return `speak:${step.trigger.kind}`;
  }
};

const kinds = (plan: Plan | undefined): readonly string[] => plan?.steps.map(label) ?? [];

const durationOf = (step: ActionStep | undefined): number =>
  step?.kind === "hold" && step.until.kind === "duration" ? step.until.ms : Number.NaN;

const nodeClipsOf = (plan: Plan | undefined) =>
  (plan?.steps ?? []).flatMap((step) => (step.kind === "clip" && step.nodeClip !== null ? [step.nodeClip] : []));

const searched = plansBySeed(context, SEARCH_SEEDS);

const sitPlans = searched.filter((plan) => plan.behavior === "sit");
const fallPlan = sitPlans.find((plan) => kinds(plan).includes("speak:fall"));
const standPlan = sitPlans.find((plan) => !kinds(plan).includes("speak:fall"));

const peekPlans = searched.filter((plan) => plan.behavior === "peek");

describe("planner", () => {
  it("ts-planner-deterministic: 同じ種の乱数は同じ計画の列を返す", () => {
    expect(plans(createRng(3), 5)).toEqual(plans(createRng(3), 5));
  });

  it("ts-planner-no-repeat: 直前が sit の時は sit を選ばず、直前が peek の時は peek を選ばない（種 1〜30）", () => {
    const repeats = PLANNER.noImmediateRepeat.flatMap((last) =>
      SEEDS.filter((seed) => nextPlan({ ...context, lastAutonomous: last }, createRng(seed)).behavior === last).map(
        (seed) => ({ last, seed }),
      ),
    );

    expect(repeats).toEqual([]);
  });

  it("ts-planner-sit: 座る計画は、椅子の手前へ歩き、向きを合わせ、座り、座り続ける。倒れる時は椅子のクリップを同時に再生し、転倒のセリフの後に起き上がる", () => {
    expect(kinds(fallPlan)).toEqual([
      "move",
      "face",
      "clip:sit_down",
      "hold:sit_idle",
      "clip:sit_lean_fall+lean_fall",
      "speak:fall",
      "clip:get_up+restore",
      "hold:idle",
    ]);
    expect(fallPlan?.steps.slice(0, 2)).toEqual([
      { kind: "move", to: { x: 2.625, z: 2.625 }, gait: "walk" },
      { kind: "face", facingDeg: 90 },
    ]);
    expect(nodeClipsOf(fallPlan)).toEqual([
      { nodeId: "chair", clip: "lean_fall" },
      { nodeId: "chair", clip: "restore" },
    ]);
    expect(durationOf(fallPlan?.steps[3])).toBeGreaterThanOrEqual(PLANNER.seatedHoldMs.min);
    expect(durationOf(fallPlan?.steps[3])).toBeLessThanOrEqual(PLANNER.seatedHoldMs.max);
  });

  it("ts-planner-sit-stand: 倒れない時の座る計画は、立ち上がって終わる", () => {
    expect(kinds(standPlan)).toEqual(["move", "face", "clip:sit_down", "hold:sit_idle", "clip:stand_up", "hold:idle"]);
  });

  it.each([
    { side: "右", clip: "clip:peek_right", x: 3.125 },
    { side: "左", clip: "clip:peek_left", x: -3.125 },
  ])("ts-planner-peek: 覗き込みの計画は、画面の端の外へ歩き、正面を向いて覗き込む（$side）", ({ clip, x }) => {
    const peek = peekPlans.find((plan) => kinds(plan).includes(clip));

    expect(kinds(peek)).toEqual(["move", "face", clip, "hold:idle"]);
    expect(peek?.steps.slice(0, 2)).toEqual([
      { kind: "move", to: { x, z: 0.375 }, gait: "walk" },
      { kind: "face", facingDeg: 0 },
    ]);
  });

  it("ts-planner-return-greet: 戻って挨拶する計画は、正面へ小走り、正面を向く、タップのセリフ、挨拶、話し終えて 5 秒待つ", () => {
    const away: PlanContext = { ...context, pose: { x: -1.625, z: 1.125, facingDeg: 90 } };

    expect(returnGreetPlan(away).steps).toEqual([
      { kind: "move", to: { x: 0.125, z: 0.625 }, gait: "run" },
      { kind: "face", facingDeg: 0 },
      { kind: "speak", trigger: { kind: "tap" } },
      { kind: "clip", clip: "greet", nodeClip: null },
      { kind: "hold", clip: "talk_idle", until: { kind: "speech-end", extraMs: 5000 } },
    ]);
  });

  it("ts-planner-no-path: 経路が無い時の計画は idle", () => {
    const walled = plansBySeed(walledContext);

    expect([...new Set(walled.map((plan) => plan.behavior))]).toEqual(["idle"]);
    expect(walled.map(kinds)).toEqual(walled.map(() => ["hold:idle"]));
  });

  it("ts-planner-peek-unavailable: 覗き込みの位置が取れない横縦比では peek を選ばない（種 1〜30）", () => {
    const behaviors = plansBySeed({ ...context, aspect: 3 }).map((plan) => plan.behavior);

    expect(behaviors.includes("peek")).toBe(false);
  });
});
