import { describe, expect, it } from "vitest";
import { BLINK } from "../../../src/contract/types";
import type { BehaviorState, RigPose } from "../../../src/contract/types";
import type { BehaviorModel } from "../../../src/renderer/character/behavior";
import {
  applyBehaviorIntent,
  clickBehavior,
  initialBehavior,
  renderLoadOf,
  stepBehavior,
} from "../../../src/renderer/character/behavior";
import { initialBlink, stepBlink } from "../../../src/renderer/character/blink";

const DT = 0.02;

type Frame = { readonly model: BehaviorModel; readonly pose: RigPose; readonly arrivedByClick: boolean };

const simulate = (start: BehaviorModel, seconds: number): readonly Frame[] => {
  const frames: Frame[] = [];
  for (const _step of Array.from({ length: Math.round(seconds / DT) })) {
    frames.push(stepBehavior(frames.at(-1)?.model ?? start, DT));
  }
  return frames;
};

const autonomous = applyBehaviorIntent(initialBehavior(), "autonomous");

const reach = (state: BehaviorState, from: BehaviorModel = autonomous): BehaviorModel => {
  const frame = simulate(from, 150).find((candidate) => candidate.model.state === state);
  expect(frame?.model.state).toBe(state);
  return frame?.model ?? from;
};

const returnedToFront = (): BehaviorModel => {
  const clicked = clickBehavior(reach("roam_walk"), false);
  const arrival = simulate(clicked.model, 3).find((frame) => frame.arrivedByClick);
  expect(arrival?.model.state).toBe("front");
  return arrival?.model ?? clicked.model;
};

describe("behavior", () => {
  it("tr-behavior-initial: 初めは正面で、正面リグを画面の中央に出す", () => {
    const { pose } = stepBehavior(initialBehavior(), DT);

    expect({ state: pose.state, view: pose.view, x: pose.anchorXRatio, visible: pose.visible }).toEqual({
      state: "front",
      view: "front",
      x: 0.5,
      visible: true,
    });
  });

  it("tr-behavior-cycle: 自律では、正面 → 歩き → 下からの覗き込み → 歩き、と進む", () => {
    const visited = simulate(autonomous, 40)
      .map((frame) => frame.pose.state)
      .filter((state, index, states) => state !== states[index - 1]);

    expect(visited.slice(0, 4)).toEqual(["front", "roam_walk", "peek_bottom", "roam_walk"]);
  });

  it("tr-behavior-first-delay: 自律になった直後は 5.5 秒、それ以降は 8.5 秒、正面に居てから歩き出す", () => {
    const stateAt = (start: BehaviorModel, seconds: number): BehaviorState | undefined =>
      simulate(start, seconds).at(-1)?.pose.state;
    const returned = returnedToFront();

    expect([stateAt(autonomous, 5.4), stateAt(autonomous, 5.6)]).toEqual(["front", "roam_walk"]);
    expect([stateAt(returned, 8.4), stateAt(returned, 8.6)]).toEqual(["front", "roam_walk"]);
  });

  it("tr-behavior-offscreen: 3 回目の歩きの後は画面の外へ出て見えなくなり、その後は出ていった側から覗き込む", () => {
    const frames = simulate(autonomous, 70);
    const exitsFromWalk = frames.flatMap((frame, index) =>
      frames[index - 1]?.model.state === "roam_walk" && frame.model.state !== "roam_walk" ? [frame.model.state] : [],
    );
    const lastOffscreen = frames.findLastIndex((frame) => frame.pose.state === "offscreen");

    expect({
      third: exitsFromWalk[2],
      visibleAtEdge: frames[lastOffscreen]?.pose.visible,
      next: frames[lastOffscreen + 1]?.pose.state,
    }).toEqual({ third: "offscreen", visibleAtEdge: false, next: "peek_right" });
  });

  it("tr-behavior-attentive: 正面待機（attentive）では、時間が過ぎても正面から動かない", () => {
    const waiting = applyBehaviorIntent(simulate(autonomous, 3).at(-1)?.model ?? autonomous, "attentive");
    const stateAfter = (seconds: number): BehaviorState | undefined => simulate(waiting, seconds).at(-1)?.pose.state;

    expect(stateAfter(60)).toBe("front");
  });

  it("tr-behavior-attentive-return: 歩き・覗き込み・画面外の途中で正面待機になると、走って正面へ戻り、着いてもセリフのきっかけを出さない", () => {
    const states: readonly BehaviorState[] = ["roam_walk", "peek_bottom", "offscreen"];
    const returning = states.map((state) => applyBehaviorIntent(reach(state), "attentive"));
    const results = returning.map((model) => {
      const frames = simulate(model, 5);
      return { state: frames.at(-1)?.pose.state, arrivedByClick: frames.some((frame) => frame.arrivedByClick) };
    });

    expect(returning.map((model) => model.state)).toEqual(["return_run", "return_run", "return_run"]);
    expect(results).toEqual([
      { state: "front", arrivedByClick: false },
      { state: "front", arrivedByClick: false },
      { state: "front", arrivedByClick: false },
    ]);
  });

  it("tr-behavior-walk-view: 右へ歩く間は右向きの横向きリグ、左へ歩く間は左向きで、歩行の振幅が在る", () => {
    const walking = simulate(reach("roam_walk"), 10).filter((frame) => frame.pose.state === "roam_walk");
    const leftPose = walking.find((frame) => frame.pose.view === "side_left")?.pose;
    const rightPose = walking.filter((frame) => frame.pose.view === "side_right").at(25)?.pose;

    expect([rightPose?.view, leftPose?.view, (rightPose?.walkAmp ?? 0) > 0]).toEqual(["side_right", "side_left", true]);
  });

  it("tr-behavior-peek-pose: 覗き込みは正面リグで、滑り込みが 0.38 秒で終わり、掴み手が出る", () => {
    const peeking = reach("peek_bottom");
    const { pose } = stepBehavior(peeking, DT);
    const slideAt = (seconds: number): number | undefined => simulate(peeking, seconds).at(-1)?.pose.peekSlidePx;

    expect(slideAt(0.2)).toBeGreaterThan(0);
    expect({ view: pose.view, slideAfter: slideAt(0.4), hands: pose.handsAlpha > 0, edge: pose.peekEdge }).toEqual({
      view: "front",
      slideAfter: 0,
      hands: true,
      edge: "bottom",
    });
  });

  it("tr-click-front: 正面で当たり判定の中をクリックすると tap になり、跳ねが 0.38 秒続く。外なら何も起きない", () => {
    const front = initialBehavior();
    const hit = clickBehavior(front, true);
    const miss = clickBehavior(front, false);
    const bounceAt = (seconds: number): number | undefined => simulate(hit.model, seconds).at(-1)?.pose.tapBounce;

    expect([hit.outcome, (bounceAt(0.2) ?? 0) > 0, bounceAt(0.4), miss.outcome]).toEqual(["tap", true, 0, "ignored"]);
    expect(miss.model).toEqual(front);
  });

  it("tr-click-return: 歩きと 3 方向の覗き込みの途中のクリックは、位置によらず走って戻り、正面に着いた時に 1 回だけきっかけを出す", () => {
    const states: readonly BehaviorState[] = ["roam_walk", "peek_bottom", "peek_left", "peek_right"];
    const results = states.map((state) => {
      const clicked = clickBehavior(reach(state), false);
      const frames = simulate(clicked.model, 5);
      return {
        outcome: clicked.outcome,
        arrivals: frames.filter((frame) => frame.arrivedByClick).length,
        final: frames.at(-1)?.pose.state,
      };
    });

    expect(results).toEqual(["return", "return", "return", "return"].map((outcome) => ({ outcome, arrivals: 1, final: "front" })));
    expect(clickBehavior(reach("roam_walk"), true).outcome).toBe("return");
  });

  it("tr-click-offscreen: 画面の外に居る間と、走って戻る途中のクリックは無視する", () => {
    const offscreen = clickBehavior(simulate(reach("offscreen"), 5.1).at(-1)?.model ?? autonomous, false);
    const running = clickBehavior(applyBehaviorIntent(reach("peek_bottom"), "attentive"), true);

    expect([offscreen.outcome, offscreen.model.state, running.outcome]).toEqual(["ignored", "offscreen", "ignored"]);
  });

  it("tr-behavior-load: 描画の負荷は、正面で跳ねも発話も無い時だけ idle", () => {
    const front = initialBehavior();
    const idle = renderLoadOf(front, false);
    const speaking = renderLoadOf(front, true);
    const walking = renderLoadOf(reach("roam_walk"), false);
    const hopping = renderLoadOf(clickBehavior(front, true).model, false);

    expect([idle, speaking, walking, hopping]).toEqual(["idle", "active", "active", "active"]);
  });

  it("tr-behavior-big-dt: 1 回に 5 秒の dt を渡しても、0.05 秒分しか進まない", () => {
    const { model } = stepBehavior(initialBehavior(), 5);

    expect(model.elapsedSec).toBeCloseTo(0.05);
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
