import {
  AUTONOMOUS_BEHAVIORS,
  CLIP_POSTURE_AFTER,
  LOCOMOTION,
  PLANNER,
  RENDER_LOAD_BY_STEP,
  UNINTERRUPTIBLE_CLIPS,
} from "../../contract/types";
import type {
  ActionStep,
  BehaviorIntent,
  BehaviorKind,
  ClickOutcome,
  ExecutorEnv,
  ExecutorState,
  FloorPoint,
  Gait,
  LayoutNode,
  Plan,
  PlanContext,
  Pose,
  RenderLoad,
  RoomLayout,
  SitInteraction,
} from "../../contract/types";
import { findPath } from "../navigation/astar";
import { decideClick, inUninterruptibleClip, tapSpeechIndex } from "./click";
import { attendPlan, nextPlan, returnGreetPlan } from "./planner";

type StepOf<Kind extends ActionStep["kind"]> = Extract<ActionStep, { readonly kind: Kind }>;

type Seat = { readonly node: LayoutNode; readonly interaction: SitInteraction };

type Progress = { readonly state: ExecutorState; readonly done: boolean; readonly leftMs: number };

type Trip = { readonly pose: Pose; readonly path: readonly FloorPoint[]; readonly leftMs: number };

const SPEED_MPS: Readonly<Record<Gait, number>> = {
  walk: LOCOMOTION.walkSpeedMps,
  run: LOCOMOTION.runSpeedMps,
};

const KEEPS_ATTENTION: readonly BehaviorKind[] = ["attend", "return-greet"];

const NO_PATH_PLAN: Plan = {
  behavior: "idle",
  steps: [{ kind: "hold", clip: "idle", until: { kind: "duration", ms: PLANNER.replanCooldownMs } }],
};

const normalizeDeg = (deg: number): number => ((deg % 360) + 360) % 360;

const signedGapDeg = (fromDeg: number, toDeg: number): number => normalizeDeg(toDeg - fromDeg + 180) - 180;

const turnToward = (fromDeg: number, toDeg: number, maxDeg: number): number => {
  const gap = signedGapDeg(fromDeg, toDeg);
  return Math.abs(gap) <= maxDeg ? normalizeDeg(toDeg) : normalizeDeg(fromDeg + Math.sign(gap) * maxDeg);
};

const headingDeg = (from: FloorPoint, to: FloorPoint): number =>
  normalizeDeg((Math.atan2(to.x - from.x, from.z - to.z) * 180) / Math.PI);

const distanceBetween = (a: FloorPoint, b: FloorPoint): number => Math.hypot(a.x - b.x, a.z - b.z);

const turnBudgetDeg = (ms: number): number => (LOCOMOTION.turnRateDegPerSec * ms) / 1000;

const travel = (pose: Pose, path: readonly FloorPoint[], speedMps: number, ms: number): Trip => {
  const [target, ...rest] = path;
  if (target === undefined) return { pose, path, leftMs: ms };
  const gap = distanceBetween(pose, target);
  if (gap <= LOCOMOTION.arriveRadiusM) return travel({ ...pose, x: target.x, z: target.z }, rest, speedMps, ms);
  const needMs = (gap / speedMps) * 1000;
  const usedMs = Math.min(needMs, ms);
  const facingDeg = turnToward(pose.facingDeg, headingDeg(pose, target), turnBudgetDeg(usedMs));
  if (needMs <= ms) return travel({ x: target.x, z: target.z, facingDeg }, rest, speedMps, ms - needMs);
  const ratio = usedMs / needMs;
  return {
    pose: { x: pose.x + (target.x - pose.x) * ratio, z: pose.z + (target.z - pose.z) * ratio, facingDeg },
    path,
    leftMs: 0,
  };
};

const seatNear = (layout: RoomLayout, pose: Pose): Seat | undefined =>
  layout.nodes
    .flatMap((node) => node.interactions.map((interaction) => ({ node, interaction })))
    .reduce<Seat | undefined>(
      (nearest, seat) =>
        nearest === undefined ||
        distanceBetween(seat.interaction.approach, pose) < distanceBetween(nearest.interaction.approach, pose)
          ? seat
          : nearest,
      undefined,
    );

const standUpSteps = (state: ExecutorState, env: ExecutorEnv): readonly ActionStep[] => {
  const seat = seatNear(env.layout, state.pose);
  if (seat === undefined) return [];
  const { characterClips, nodeClips } = seat.interaction;
  if (state.posture === "seated") return [{ kind: "clip", clip: characterClips.exit, nodeClip: null }];
  if (state.posture === "floored") {
    const nodeClip = nodeClips === null ? null : { nodeId: seat.node.id, clip: nodeClips.recover };
    return [{ kind: "clip", clip: characterClips.recover, nodeClip }];
  }
  return [];
};

const contextOf = (state: ExecutorState, env: ExecutorEnv): PlanContext => ({
  layout: env.layout,
  grid: env.grid,
  aspect: env.aspect,
  pose: state.pose,
  posture: state.posture,
  lastAutonomous: state.lastAutonomous,
});

const switchTo = (state: ExecutorState, plan: Plan, env: ExecutorEnv): ExecutorState => ({
  ...state,
  plan: { behavior: plan.behavior, steps: [...standUpSteps(state, env), ...plan.steps] },
  stepIndex: 0,
  stepElapsedMs: 0,
  stepStarted: false,
  path: [],
});

const replan = (state: ExecutorState, env: ExecutorEnv): ExecutorState => {
  const context = contextOf(state, env);
  const plan = state.intent === "attentive" ? attendPlan(context) : nextPlan(context, env.rng);
  const autonomous = AUTONOMOUS_BEHAVIORS.find((behavior) => behavior === plan.behavior);
  return { ...switchTo(state, plan, env), lastAutonomous: autonomous ?? state.lastAutonomous };
};

const startStep = (state: ExecutorState, step: ActionStep, env: ExecutorEnv): ExecutorState => {
  switch (step.kind) {
    case "move": {
      const route = findPath(env.grid, state.pose, step.to);
      if (!route.ok) return switchTo(state, NO_PATH_PLAN, env);
      env.ports.playLoop(step.gait);
      return { ...state, stepStarted: true, path: [...route.value.slice(1, -1), step.to] };
    }
    case "face":
      return { ...state, stepStarted: true };
    case "clip":
      env.ports.playOnce(step.clip);
      if (step.nodeClip !== null) env.ports.playNodeClip(step.nodeClip.nodeId, step.nodeClip.clip);
      return { ...state, stepStarted: true };
    case "hold":
      env.ports.playLoop(step.clip);
      return { ...state, stepStarted: true };
    case "speak":
      env.ports.requestSpeech(step.trigger);
      return { ...state, stepStarted: true };
  }
};

const runMove = (state: ExecutorState, step: StepOf<"move">, ms: number): Progress => {
  const trip = travel(state.pose, state.path, SPEED_MPS[step.gait], ms);
  return { state: { ...state, pose: trip.pose, path: trip.path }, done: trip.path.length === 0, leftMs: trip.leftMs };
};

const runFace = (state: ExecutorState, step: StepOf<"face">, ms: number): Progress => {
  const gapDeg = Math.abs(signedGapDeg(state.pose.facingDeg, step.facingDeg));
  const done = gapDeg <= turnBudgetDeg(ms);
  const facingDeg = turnToward(state.pose.facingDeg, step.facingDeg, turnBudgetDeg(ms));
  return {
    state: { ...state, pose: { ...state.pose, facingDeg } },
    done,
    leftMs: done ? ms - (gapDeg / LOCOMOTION.turnRateDegPerSec) * 1000 : 0,
  };
};

const elapse = (state: ExecutorState, ms: number, limitMs: number): Progress => {
  const elapsedMs = state.stepElapsedMs + ms;
  return elapsedMs >= limitMs
    ? { state, done: true, leftMs: elapsedMs - limitMs }
    : { state: { ...state, stepElapsedMs: elapsedMs }, done: false, leftMs: 0 };
};

const runHold = (state: ExecutorState, step: StepOf<"hold">, ms: number, env: ExecutorEnv): Progress => {
  const { until } = step;
  switch (until.kind) {
    case "duration":
      return elapse(state, ms, until.ms);
    case "speech-end":
      return env.ports.speaking() ? { state: { ...state, stepElapsedMs: 0 }, done: false, leftMs: 0 } : elapse(state, ms, until.extraMs);
    case "forever":
      return { state, done: state.intent === "autonomous", leftMs: ms };
  }
};

const runStep = (state: ExecutorState, step: ActionStep, ms: number, env: ExecutorEnv): Progress => {
  switch (step.kind) {
    case "move":
      return runMove(state, step, ms);
    case "face":
      return runFace(state, step, ms);
    case "clip":
      return { state, done: env.ports.clipFinished(step.clip), leftMs: 0 };
    case "hold":
      return runHold(state, step, ms, env);
    case "speak":
      return { state, done: true, leftMs: ms };
  }
};

const interruptAfterClip = (state: ExecutorState, env: ExecutorEnv): ExecutorState => {
  const context = contextOf(state, env);
  if (state.pendingReturn) return switchTo({ ...state, pendingReturn: false }, returnGreetPlan(context), env);
  if (state.intent === "attentive" && !KEEPS_ATTENTION.includes(state.plan.behavior)) {
    return switchTo(state, attendPlan(context), env);
  }
  return state;
};

const finishStep = (state: ExecutorState, step: ActionStep, env: ExecutorEnv): ExecutorState => {
  const next = { ...state, stepIndex: state.stepIndex + 1, stepElapsedMs: 0, stepStarted: false, path: [] };
  if (step.kind !== "clip") return next;
  const settled = { ...next, posture: CLIP_POSTURE_AFTER[step.clip] ?? next.posture };
  return UNINTERRUPTIBLE_CLIPS.includes(step.clip) ? interruptAfterClip(settled, env) : settled;
};

const advance = (state: ExecutorState, ms: number, env: ExecutorEnv): ExecutorState => {
  const step = state.plan.steps[state.stepIndex];
  if (step === undefined) return advance(replan(state, env), ms, env);
  const live = state.stepStarted ? state : startStep(state, step, env);
  if (!live.stepStarted) return advance(live, ms, env);
  const progress = runStep(live, step, ms, env);
  return progress.done ? advance(finishStep(progress.state, step, env), progress.leftMs, env) : progress.state;
};

export const initialExecutorState = (layout: RoomLayout): ExecutorState => ({
  plan: { behavior: "idle", steps: [] },
  stepIndex: 0,
  stepElapsedMs: 0,
  stepStarted: false,
  path: [],
  pose: layout.frontSpot,
  posture: "standing",
  intent: "autonomous",
  pendingReturn: false,
  lastAutonomous: null,
});

export const stepExecutor = (state: ExecutorState, dtMs: number, env: ExecutorEnv): ExecutorState => {
  const next = advance(state, dtMs, env);
  env.ports.setPose(next.pose);
  return next;
};

const returnNow = (state: ExecutorState, env: ExecutorEnv): ExecutorState =>
  switchTo(state, returnGreetPlan(contextOf(state, env)), env);

const CLICK_ACTIONS: Readonly<Record<ClickOutcome, (state: ExecutorState, env: ExecutorEnv) => ExecutorState>> = {
  "return-now": returnNow,
  "stand-then-return": returnNow,
  queued: (state) => ({ ...state, pendingReturn: true }),
  retalk: (state) => ({
    ...state,
    stepIndex: tapSpeechIndex(state.plan),
    stepElapsedMs: 0,
    stepStarted: false,
    path: [],
  }),
  ignored: (state) => state,
};

export const applyClick = (state: ExecutorState, env: ExecutorEnv): ExecutorState =>
  CLICK_ACTIONS[decideClick(state)](state, env);

export const applyIntent = (state: ExecutorState, intent: BehaviorIntent, env: ExecutorEnv): ExecutorState => {
  const next = { ...state, intent };
  const redirects = intent === "attentive" && !KEEPS_ATTENTION.includes(next.plan.behavior) && !inUninterruptibleClip(next);
  return redirects ? switchTo(next, attendPlan(contextOf(next, env)), env) : next;
};

export const renderLoadOf = (state: ExecutorState, speaking: boolean): RenderLoad => {
  if (speaking) return "active";
  const step = state.plan.steps[state.stepIndex];
  return step === undefined ? "idle" : RENDER_LOAD_BY_STEP[step.kind];
};
