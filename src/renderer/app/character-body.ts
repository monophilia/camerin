import type {
  Expression,
  PresenceNotice,
  SpeechTrigger,
  StageFrame,
  StageHandles,
  VisemeWeights,
} from "../../contract/types";
import { applyBehaviorIntent, clickBehavior, initialBehavior, renderLoadOf, stepBehavior } from "../character/behavior";
import type { BehaviorModel } from "../character/behavior";
import { initialBlink, stepBlink } from "../character/blink";

export type Face = {
  mouth(weights: VisemeWeights): void;
  expression(value: Expression): void;
};

export type CharacterBody = {
  step(dtMs: number): StageFrame;
  click(x: number, y: number): void;
  applyPresence(notice: PresenceNotice): void;
};

type SpeechPorts = {
  request(trigger: SpeechTrigger): void;
  speaking(): boolean;
};

type BodyDeps = {
  readonly rng: () => number;
  readonly speech: SpeechPorts;
};

const MS_PER_SECOND = 1000;

const SILENT_FACE: Face = { mouth: () => undefined, expression: () => undefined };

const RESTING_FRAME: StageFrame = { load: "idle", pose: stepBehavior(initialBehavior(), 0).pose };

const NO_BODY: CharacterBody = { step: () => RESTING_FRAME, click: () => undefined, applyPresence: () => undefined };

export const faceOf = (stage: StageHandles | null): Face =>
  stage === null
    ? SILENT_FACE
    : { mouth: (weights) => stage.rig.setMouth(weights), expression: (value) => stage.rig.setExpression(value) };

const createStageBody = (stage: StageHandles, deps: BodyDeps): CharacterBody => {
  const behavior: { current: BehaviorModel } = { current: initialBehavior() };
  const blink = { current: initialBlink(deps.rng) };

  return {
    step: (dtMs) => {
      const stepped = stepBehavior(behavior.current, dtMs / MS_PER_SECOND);
      behavior.current = stepped.model;
      if (stepped.arrivedByClick) deps.speech.request({ kind: "tap" });
      const blinked = stepBlink(blink.current, dtMs, deps.rng);
      blink.current = blinked.state;
      stage.rig.setBlink(blinked.closed);
      return { load: renderLoadOf(behavior.current, deps.speech.speaking()), pose: stepped.pose };
    },
    click: (x, y) => {
      const clicked = clickBehavior(behavior.current, stage.isCharacterHit(x, y));
      behavior.current = clicked.model;
      if (clicked.outcome === "tap") deps.speech.request({ kind: "tap" });
    },
    applyPresence: (notice) => {
      stage.setVisible(notice.mode !== "hidden");
      stage.setOnBattery(notice.onBattery);
      behavior.current = applyBehaviorIntent(behavior.current, notice.intent);
    },
  };
};

export const bodyOf = (stage: StageHandles | null, deps: BodyDeps): CharacterBody =>
  stage === null ? NO_BODY : createStageBody(stage, deps);
