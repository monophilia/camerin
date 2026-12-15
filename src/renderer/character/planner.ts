import { AUTONOMOUS_BEHAVIORS, PLANNER } from "../../contract/types";
import type {
  ActionStep,
  AutonomousBehavior,
  CharacterClip,
  FloorPoint,
  Gait,
  LayoutNode,
  Plan,
  PlanContext,
  RoomLayout,
  SitInteraction,
} from "../../contract/types";
import { findPath } from "../navigation/astar";
import { peekPoint } from "../navigation/screen-edge";

type Range = { readonly min: number; readonly max: number };

type PeekTarget = { readonly point: FloorPoint; readonly clip: CharacterClip };

type Seat = { readonly node: LayoutNode; readonly interaction: SitInteraction };

type NodeClip = { readonly nodeId: string; readonly clip: string };

const FACING_CAMERA_DEG = 0;

const between = (range: Range, rng: () => number): number =>
  range.min + Math.floor(rng() * (range.max - range.min + 1));

const pick = <T>(items: readonly T[], rng: () => number): T | undefined => items[Math.floor(rng() * items.length)];

const holdFor = (clip: CharacterClip, ms: number): ActionStep => ({
  kind: "hold",
  clip,
  until: { kind: "duration", ms },
});

const walkTo = (context: PlanContext, to: FloorPoint): ActionStep | undefined =>
  findPath(context.grid, context.pose, to).ok ? { kind: "move", to, gait: "walk" } : undefined;

const withReplanHold = (
  behavior: AutonomousBehavior,
  approach: ActionStep | undefined,
  rest: readonly ActionStep[],
): Plan | undefined =>
  approach === undefined
    ? undefined
    : { behavior, steps: [approach, ...rest, holdFor("idle", PLANNER.replanCooldownMs)] };

const idlePlan = (rng: () => number): Plan => ({
  behavior: "idle",
  steps: [holdFor("idle", between(PLANNER.idleHoldMs, rng))],
});

const wanderPlan = (context: PlanContext, rng: () => number): Plan | undefined => {
  const waypoint = pick(context.layout.waypoints, rng);
  if (waypoint === undefined) return undefined;
  const pause = holdFor("idle", between(PLANNER.wanderPauseMs, rng));
  return withReplanHold("wander", walkTo(context, { x: waypoint.x, z: waypoint.z }), [pause]);
};

const peekTargets = (context: PlanContext): readonly PeekTarget[] =>
  context.layout.peekSpots.flatMap((spot) => {
    const point = peekPoint(context.layout, spot.side, spot.z, context.aspect);
    return point.ok ? [{ point: point.value, clip: spot.clip }] : [];
  });

const peekPlan = (context: PlanContext, targets: readonly PeekTarget[], rng: () => number): Plan | undefined => {
  const target = pick(targets, rng);
  if (target === undefined) return undefined;
  return withReplanHold("peek", walkTo(context, target.point), [
    { kind: "face", facingDeg: FACING_CAMERA_DEG },
    { kind: "clip", clip: target.clip, nodeClip: null },
  ]);
};

const seatsOf = (layout: RoomLayout): readonly Seat[] =>
  layout.nodes.flatMap((node) => node.interactions.map((interaction) => ({ node, interaction })));

const seatNodeClip = (seat: Seat, which: "accident" | "recover"): NodeClip | null =>
  seat.interaction.nodeClips === null ? null : { nodeId: seat.node.id, clip: seat.interaction.nodeClips[which] };

const sitPlan = (context: PlanContext, rng: () => number): Plan | undefined => {
  const seat = pick(seatsOf(context.layout), rng);
  if (seat === undefined) return undefined;
  const { approach, characterClips } = seat.interaction;
  const seated = holdFor(characterClips.loop, between(PLANNER.seatedHoldMs, rng));
  const ending: readonly ActionStep[] =
    rng() < PLANNER.fallProbability
      ? [
          { kind: "clip", clip: characterClips.accident, nodeClip: seatNodeClip(seat, "accident") },
          { kind: "speak", trigger: { kind: "fall" } },
          { kind: "clip", clip: characterClips.recover, nodeClip: seatNodeClip(seat, "recover") },
        ]
      : [{ kind: "clip", clip: characterClips.exit, nodeClip: null }];
  return withReplanHold("sit", walkTo(context, { x: approach.x, z: approach.z }), [
    { kind: "face", facingDeg: approach.facingDeg },
    { kind: "clip", clip: characterClips.enter, nodeClip: null },
    seated,
    ...ending,
  ]);
};

const weightSum = (behaviors: readonly AutonomousBehavior[]): number =>
  behaviors.reduce((sum, behavior) => sum + PLANNER.weights[behavior], 0);

const candidatesOf = (context: PlanContext, canPeek: boolean): readonly AutonomousBehavior[] =>
  AUTONOMOUS_BEHAVIORS.filter((behavior) => {
    const repeated =
      behavior === context.lastAutonomous && PLANNER.noImmediateRepeat.some((blocked) => blocked === behavior);
    return !repeated && (behavior !== "peek" || canPeek);
  });

const choose = (candidates: readonly AutonomousBehavior[], rng: () => number): AutonomousBehavior => {
  const target = rng() * weightSum(candidates);
  return candidates.find((_, index) => target < weightSum(candidates.slice(0, index + 1))) ?? "idle";
};

export const nextPlan = (context: PlanContext, rng: () => number): Plan => {
  const targets = peekTargets(context);
  const behavior = choose(candidatesOf(context, targets.length > 0), rng);
  const plan = {
    idle: () => idlePlan(rng),
    wander: () => wanderPlan(context, rng),
    peek: () => peekPlan(context, targets, rng),
    sit: () => sitPlan(context, rng),
  }[behavior]();
  return plan ?? idlePlan(rng);
};

const toFrontSpot = (context: PlanContext, gait: Gait): readonly ActionStep[] => {
  const { frontSpot } = context.layout;
  return [
    { kind: "move", to: { x: frontSpot.x, z: frontSpot.z }, gait },
    { kind: "face", facingDeg: frontSpot.facingDeg },
  ];
};

export const returnGreetPlan = (context: PlanContext): Plan => ({
  behavior: "return-greet",
  steps: [
    ...toFrontSpot(context, "run"),
    { kind: "speak", trigger: { kind: "tap" } },
    { kind: "clip", clip: "greet", nodeClip: null },
    {
      kind: "hold",
      clip: "talk_idle",
      until: { kind: "speech-end", extraMs: PLANNER.attentiveHoldAfterSpeechMs },
    },
  ],
});

export const attendPlan = (context: PlanContext): Plan => ({
  behavior: "attend",
  steps: [...toFrontSpot(context, "walk"), { kind: "hold", clip: "talk_idle", until: { kind: "forever" } }],
});
