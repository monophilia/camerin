import type {
  AudioPort,
  ExecutorEnv,
  ExecutorPorts,
  ExecutorState,
  PresenceMode,
  PresenceNotice,
  RenderLoad,
  SceneHandles,
  SpeechPayload,
  SpeechTrigger,
} from "../../contract/types";
import { initialBlink, stepBlink } from "../character/blink";
import { applyClick, applyIntent, initialExecutorState, renderLoadOf, stepExecutor } from "../character/executor";
import { buildGrid } from "../navigation/grid";
import { createSpeechPlayer } from "../speech/player";
import { createSpeechSession } from "./speech-session";

type RuntimeDeps = {
  readonly canvas: HTMLElement;
  readonly audio: AudioPort;
  readonly rng: () => number;
  bubble(text: string, speaking: boolean): void;
  volume(): number;
  fetchSpeech(trigger: SpeechTrigger): Promise<SpeechPayload | null>;
};

export type CharacterRuntime = {
  start(): void;
  applyPresence(notice: PresenceNotice): void;
  requestSpeech(trigger: SpeechTrigger): void;
  pushSpeech(payload: SpeechPayload): void;
};

export const createCharacterRuntime = (scene: SceneHandles, deps: RuntimeDeps): CharacterRuntime => {
  const grid = buildGrid(scene.layout);
  const mode: { current: PresenceMode | null } = { current: null };
  const executor: { current: ExecutorState } = { current: initialExecutorState(scene.layout) };
  const blink = { current: initialBlink(deps.rng) };

  const player = createSpeechPlayer({
    mouth: (weights) => scene.rig.setVisemes(weights),
    expression: (value) => scene.rig.setExpression(value),
    bubble: deps.bubble,
    volume: deps.volume,
    audio: deps.audio,
  });
  const session = createSpeechSession({
    player,
    fetchSpeech: deps.fetchSpeech,
    canSpeak: () => mode.current !== "hidden",
  });

  const ports: ExecutorPorts = {
    setPose: (pose) => scene.rig.setPose(pose),
    playLoop: (clip) => scene.rig.playLoop(clip),
    playOnce: (clip) => scene.rig.playOnce(clip),
    clipFinished: (clip) => scene.rig.clipFinished(clip),
    playNodeClip: (nodeId, clip) => scene.playNodeClip(nodeId, clip),
    requestSpeech: (trigger) => session.request(trigger),
    speaking: () => session.speaking(),
  };

  const envOf = (): ExecutorEnv => ({ ports, layout: scene.layout, grid, aspect: scene.aspect(), rng: deps.rng });

  const frame = (dtMs: number): RenderLoad => {
    session.tick(dtMs);
    executor.current = stepExecutor(executor.current, dtMs, envOf());
    const blinked = stepBlink(blink.current, dtMs, deps.rng);
    blink.current = blinked.state;
    scene.rig.setBlink(blinked.closed);
    return renderLoadOf(executor.current, session.speaking());
  };

  const onCanvasClick = (event: MouseEvent): void => {
    if (mode.current !== "manual") return;
    const bounds = deps.canvas.getBoundingClientRect();
    if (!scene.isCharacterHit(event.clientX - bounds.left, event.clientY - bounds.top)) return;
    executor.current = applyClick(executor.current, envOf());
  };

  const onVisibilityChange = (): void => {
    if (deps.canvas.ownerDocument.visibilityState === "hidden") {
      session.hold();
      return;
    }
    session.release();
  };

  return {
    start: () => {
      deps.canvas.addEventListener("click", onCanvasClick);
      deps.canvas.ownerDocument.addEventListener("visibilitychange", onVisibilityChange);
      onVisibilityChange();
      scene.run(frame);
    },
    applyPresence: (notice) => {
      const previous = mode.current;
      mode.current = notice.mode;
      scene.setVisible(notice.mode !== "hidden");
      scene.setOnBattery(notice.onBattery);
      executor.current = applyIntent(executor.current, notice.intent, envOf());
      if (notice.mode === "hidden") session.discard();
      if (notice.mode === "manual" && previous !== "manual") session.request({ kind: "greeting" });
    },
    requestSpeech: (trigger) => session.request(trigger),
    pushSpeech: (payload) => session.push(payload),
  };
};
