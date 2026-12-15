import type {
  ExecutorEnv,
  ExecutorPorts,
  ExecutorState,
  Expression,
  PresenceNotice,
  RenderLoad,
  SceneHandles,
  SpeechTrigger,
  VisemeWeights,
} from "../../contract/types";
import { initialBlink, stepBlink } from "../character/blink";
import { applyClick, applyIntent, initialExecutorState, renderLoadOf, stepExecutor } from "../character/executor";
import { buildGrid } from "../navigation/grid";

export type Face = {
  mouth(weights: VisemeWeights): void;
  expression(value: Expression): void;
};

export type CharacterBody = {
  step(dtMs: number): RenderLoad;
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

const SILENT_FACE: Face = { mouth: () => undefined, expression: () => undefined };

const NO_BODY: CharacterBody = { step: () => "idle", click: () => undefined, applyPresence: () => undefined };

export const faceOf = (scene: SceneHandles | null): Face =>
  scene === null
    ? SILENT_FACE
    : { mouth: (weights) => scene.rig.setVisemes(weights), expression: (value) => scene.rig.setExpression(value) };

const createSceneBody = (scene: SceneHandles, deps: BodyDeps): CharacterBody => {
  const grid = buildGrid(scene.layout);
  const executor: { current: ExecutorState } = { current: initialExecutorState(scene.layout) };
  const blink = { current: initialBlink(deps.rng) };

  const ports: ExecutorPorts = {
    setPose: (pose) => scene.rig.setPose(pose),
    playLoop: (clip) => scene.rig.playLoop(clip),
    playOnce: (clip) => scene.rig.playOnce(clip),
    clipFinished: (clip) => scene.rig.clipFinished(clip),
    playNodeClip: (nodeId, clip) => scene.playNodeClip(nodeId, clip),
    requestSpeech: (trigger) => deps.speech.request(trigger),
    speaking: () => deps.speech.speaking(),
  };

  const envOf = (): ExecutorEnv => ({ ports, layout: scene.layout, grid, aspect: scene.aspect(), rng: deps.rng });

  return {
    step: (dtMs) => {
      executor.current = stepExecutor(executor.current, dtMs, envOf());
      const blinked = stepBlink(blink.current, dtMs, deps.rng);
      blink.current = blinked.state;
      scene.rig.setBlink(blinked.closed);
      return renderLoadOf(executor.current, deps.speech.speaking());
    },
    click: (x, y) => {
      if (!scene.isCharacterHit(x, y)) return;
      executor.current = applyClick(executor.current, envOf());
    },
    applyPresence: (notice) => {
      scene.setVisible(notice.mode !== "hidden");
      scene.setOnBattery(notice.onBattery);
      executor.current = applyIntent(executor.current, notice.intent, envOf());
    },
  };
};

export const bodyOf = (scene: SceneHandles | null, deps: BodyDeps): CharacterBody =>
  scene === null ? NO_BODY : createSceneBody(scene, deps);
