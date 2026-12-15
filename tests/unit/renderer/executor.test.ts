import { describe, expect, it } from "vitest";
import { BLINK, DEFAULT_ROOM_LAYOUT, LOCOMOTION, PLANNER } from "../../../src/contract/types";
import type {
  ActionStep,
  BehaviorIntent,
  CharacterClip,
  ExecutorEnv,
  ExecutorPorts,
  ExecutorState,
  Plan,
  PlanContext,
  Pose,
  SpeechTrigger,
} from "../../../src/contract/types";
import { initialBlink, stepBlink } from "../../../src/renderer/character/blink";
import { decideClick } from "../../../src/renderer/character/click";
import {
  applyClick,
  applyIntent,
  initialExecutorState,
  renderLoadOf,
  stepExecutor,
} from "../../../src/renderer/character/executor";
import { returnGreetPlan } from "../../../src/renderer/character/planner";
import { buildGrid } from "../../../src/renderer/navigation/grid";
import { createRng } from "../../../src/shared/rng";

const layout = DEFAULT_ROOM_LAYOUT;

const grid = buildGrid(layout);

const aspect = 1.6;

const planContext: PlanContext = { layout, grid, aspect, pose: layout.frontSpot, posture: "standing", lastAutonomous: null };

const SEAT: Pose = { x: 2.625, z: 2.625, facingDeg: 90 };

const AWAY: Pose = { x: -3.375, z: 0.625, facingDeg: 90 };

const hold = (clip: CharacterClip, ms: number): ActionStep => ({ kind: "hold", clip, until: { kind: "duration", ms } });

const play = (clip: CharacterClip, nodeClip: { nodeId: string; clip: string } | null = null): ActionStep => ({
  kind: "clip",
  clip,
  nodeClip,
});

const approachSteps: readonly ActionStep[] = [
  { kind: "move", to: { x: SEAT.x, z: SEAT.z }, gait: "walk" },
  { kind: "face", facingDeg: SEAT.facingDeg },
  play("sit_down"),
  hold("sit_idle", 15000),
];

const sitPlan: Plan = {
  behavior: "sit",
  steps: [...approachSteps, play("stand_up"), hold("idle", PLANNER.replanCooldownMs)],
};

const fallPlan: Plan = {
  behavior: "sit",
  steps: [
    ...approachSteps,
    play("sit_lean_fall", { nodeId: "chair", clip: "lean_fall" }),
    { kind: "speak", trigger: { kind: "fall" } },
    play("get_up", { nodeId: "chair", clip: "restore" }),
    hold("idle", PLANNER.replanCooldownMs),
  ],
};

const wanderPlan: Plan = {
  behavior: "wander",
  steps: [{ kind: "move", to: { x: 1.125, z: 0.625 }, gait: "walk" }, hold("idle", 5000)],
};

const stateOf = (plan: Plan, stepIndex: number, overrides: Partial<ExecutorState> = {}): ExecutorState => ({
  ...initialExecutorState(layout),
  plan,
  stepIndex,
  ...overrides,
});

const seatedOf = (plan: Plan, stepIndex: number): ExecutorState =>
  stateOf(plan, stepIndex, { pose: SEAT, posture: "seated" });

const distance = (from: Pose, to: Pose): number => Math.hypot(to.x - from.x, to.z - from.z);

const createHarness = () => {
  const loops: CharacterClip[] = [];
  const onces: CharacterClip[] = [];
  const nodeClips: (readonly [string, string])[] = [];
  const speeches: SpeechTrigger[] = [];
  const finished = new Set<CharacterClip>();
  const speaking = { current: false };
  const ports: ExecutorPorts = {
    setPose: () => undefined,
    playLoop: (clip) => {
      loops.push(clip);
    },
    playOnce: (clip) => {
      onces.push(clip);
    },
    clipFinished: (clip) => finished.has(clip),
    playNodeClip: (nodeId, clip) => {
      nodeClips.push([nodeId, clip]);
    },
    requestSpeech: (trigger) => {
      speeches.push(trigger);
      speaking.current = true;
    },
    speaking: () => speaking.current,
  };
  const env: ExecutorEnv = { ports, layout, grid, aspect, rng: createRng(1) };
  return {
    loops,
    onces,
    nodeClips,
    speeches,
    finished,
    speaking,
    step: (state: ExecutorState, ms: number): ExecutorState => stepExecutor(state, ms, env),
    click: (state: ExecutorState): ExecutorState => applyClick(state, env),
    intent: (state: ExecutorState, intent: BehaviorIntent): ExecutorState => applyIntent(state, intent, env),
  };
};

describe("click", () => {
  it("ts-click-outcomes: クリックの裁定は、歩行中は return-now、着席中は stand-then-return、転倒中は queued、挨拶中は retalk、戻る途中は ignored", () => {
    const greet = returnGreetPlan(planContext);
    const walking = stateOf(sitPlan, 0);
    const seated = seatedOf(sitPlan, 3);
    const falling = seatedOf(fallPlan, 4);
    const greeting = stateOf(greet, 3);
    const returning = stateOf(greet, 0);

    expect([
      decideClick(walking),
      decideClick(seated),
      decideClick(falling),
      decideClick(greeting),
      decideClick(returning),
    ]).toEqual(["return-now", "stand-then-return", "queued", "retalk", "ignored"]);
  });
});

describe("executor", () => {
  it("ts-executor-move: 歩行は 1 秒で 0.9m 進み、着いたら次の手順へ進む", () => {
    const h = createHarness();
    const start = stateOf(wanderPlan, 0);
    const brief = h.step(start, 100);
    const after = h.step(start, 1000);
    const arrived = h.step(after, 1000);

    expect(distance(start.pose, after.pose)).toBeCloseTo(LOCOMOTION.walkSpeedMps, 5);
    expect(brief.pose.facingDeg).toBeCloseTo((LOCOMOTION.turnRateDegPerSec * 100) / 1000, 5);
    expect([arrived.pose.x, arrived.pose.z, arrived.stepIndex]).toEqual([1.125, 0.625, 1]);
    expect(h.loops).toEqual(["walk", "walk", "idle"]);
  });

  it("ts-executor-run: クリックで戻る時は run のクリップで 1 秒に 2.2m 進む", () => {
    const h = createHarness();
    const start = stateOf(wanderPlan, 1, { pose: AWAY });
    const after = h.step(h.click(start), 1000);

    expect([h.loops.at(-1), distance(start.pose, after.pose)]).toEqual([
      "run",
      expect.closeTo(LOCOMOTION.runSpeedMps, 5),
    ]);
  });

  it("ts-executor-clip-posture: 座るクリップが終わると姿勢が seated になり、終わるまでは次へ進まない", () => {
    const h = createHarness();
    const sitting = stateOf(sitPlan, 2, { pose: SEAT });
    const during = h.step(h.step(sitting, 1000), 1000);
    h.finished.add("sit_down");
    const after = h.step(during, 16);

    expect(during.posture).toBe("standing");
    expect([during.stepIndex, after.posture]).toEqual([2, "seated"]);
  });

  it("ts-executor-node-clip: 倒れるクリップの開始で、椅子の倒れるクリップも同時に再生する", () => {
    const h = createHarness();
    h.step(seatedOf(fallPlan, 4), 16);

    expect(h.nodeClips).toEqual([["chair", "lean_fall"]]);
  });

  it("ts-executor-stand-then-return: 着席中のクリックは、立ち上がってから戻る。座ったまま移動しない", () => {
    const h = createHarness();
    const seated = seatedOf(sitPlan, 3);
    const after = h.step(h.click(seated), 100);

    expect(h.onces.slice(-1)).toEqual(["stand_up"]);
    expect([after.pose.x, after.pose.z, h.loops.includes("run")]).toEqual([SEAT.x, SEAT.z, false]);
  });

  it("ts-executor-speech-end: 話し終わるまで待つ手順は、話し中は進まず、話し終えてから余白の時間で進む", () => {
    const h = createHarness();
    const waiting = stateOf(returnGreetPlan(planContext), 4, { intent: "attentive", stepStarted: true });
    h.speaking.current = true;
    const whileSpeaking = h.step(waiting, 10000);
    h.speaking.current = false;
    const justBefore = h.step(whileSpeaking, PLANNER.attentiveHoldAfterSpeechMs - 1);
    const atExtra = h.step(justBefore, 1);

    expect([whileSpeaking.stepIndex, justBefore.stepIndex, atExtra.plan.behavior]).toEqual([4, 4, "attend"]);
  });

  it("ts-executor-intent: 計画が終わると、intent が autonomous なら自律の計画、attentive なら正面で待つ計画になる", () => {
    const h = createHarness();
    const finishing = stateOf({ behavior: "idle", steps: [hold("idle", 1000)] }, 0);
    const autonomousNext = h.step({ ...finishing, intent: "autonomous" }, 1000);
    const attentiveNext = h.step({ ...finishing, intent: "attentive" }, 1000);

    expect([autonomousNext.plan.behavior === "attend", attentiveNext.plan.behavior]).toEqual([false, "attend"]);
  });

  it("ts-executor-load: 描画の負荷は、待機は idle、移動と発話中は active", () => {
    const holding = stateOf({ behavior: "idle", steps: [hold("idle", 5000)] }, 0);
    const moving = stateOf(sitPlan, 0);

    expect([renderLoadOf(holding, false), renderLoadOf(moving, false), renderLoadOf(holding, true)]).toEqual([
      "idle",
      "active",
      "active",
    ]);
  });

  it("ts-executor-queued-click: 転倒中のクリックは捨てず、倒れるクリップが終わった時点で、椅子の戻るクリップと同時に起き上がってから戻って挨拶する", () => {
    const h = createHarness();
    const falling = h.step(seatedOf(fallPlan, 4), 16);
    const duringFall = h.click(falling);
    h.finished.add("sit_lean_fall");
    const recovering = h.step(duringFall, 16);
    h.finished.add("get_up");
    const afterGetUp = h.step(recovering, 16);

    expect([duringFall.plan.behavior, afterGetUp.plan.behavior, afterGetUp.posture, h.nodeClips]).toEqual([
      "sit",
      "return-greet",
      "standing",
      [
        ["chair", "lean_fall"],
        ["chair", "restore"],
      ],
    ]);
  });

  it("ts-executor-intent-seated: 着席中に attentive になると、立ち上がってから正面で待つ計画に移る", () => {
    const h = createHarness();
    const attending = h.intent(seatedOf(sitPlan, 3), "attentive");
    const standing = h.step(attending, 16);
    h.finished.add("stand_up");
    const after = h.step(standing, 16);

    expect([h.onces.at(-1), after.plan.behavior, after.posture]).toEqual(["stand_up", "attend", "standing"]);
  });

  it("ts-executor-queued-sitdown: 座る途中のクリックは、座るクリップが終わった時点で残りの手順を捨て、立ち上がってから戻って挨拶する", () => {
    const h = createHarness();
    const sitting = h.step(stateOf(sitPlan, 2, { pose: SEAT }), 16);
    const clicked = h.click(sitting);
    h.finished.add("sit_down");
    const after = h.step(clicked, 16);

    expect([h.onces, after.plan.behavior, after.pendingReturn]).toEqual([
      ["sit_down", "stand_up"],
      "return-greet",
      false,
    ]);
  });

  it("ts-executor-intent-floored: 転倒して床にいる間に attentive になると、椅子の戻るクリップと同時に起き上がってから、正面で待つ計画に移る", () => {
    const h = createHarness();
    const falling = h.step(seatedOf(fallPlan, 4), 16);
    const attending = h.intent(falling, "attentive");
    h.finished.add("sit_lean_fall");
    const recovering = h.step(attending, 16);
    h.finished.add("get_up");
    const after = h.step(recovering, 16);

    expect(attending.plan.behavior).toBe("sit");
    expect([h.nodeClips.at(-1), after.plan.behavior, after.posture]).toEqual([["chair", "restore"], "attend", "standing"]);
  });
});

describe("blink", () => {
  const DT_MS = 1;

  const closedTrace = (rng: () => number, frames: number): readonly number[] => {
    const state = { current: initialBlink(rng) };
    return Array.from({ length: frames }, () => {
      const next = stepBlink(state.current, DT_MS, rng);
      state.current = next.state;
      return next.closed;
    });
  };

  it.each([0, 0.5, 0.99])(
    "ts-blink: まばたきは間隔の範囲内で始まり、閉じる量は 0 以上 1 以下で、closeSec の後に 0 へ戻る（乱数 %s）",
    (value) => {
      const samples = closedTrace(() => value, 5500);
      const firstClose = samples.findIndex((closed) => closed > 0);
      const firstCloseAtSec = ((firstClose + 1) * DT_MS) / 1000;
      const afterClose = samples[firstClose + Math.round(BLINK.closeSec * 1000) + 10];

      expect(firstClose).toBeGreaterThanOrEqual(0);
      expect([
        firstCloseAtSec >= BLINK.minIntervalSec,
        firstCloseAtSec <= BLINK.maxIntervalSec,
        Math.max(...samples) <= 1,
        afterClose,
      ]).toEqual([true, true, true, 0]);
      expect(Math.min(...samples)).toBe(0);
      expect(Math.max(...samples)).toBeGreaterThan(0.9);
    },
  );
});
