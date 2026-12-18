import type {
  AudioPort,
  PresenceMode,
  PresenceNotice,
  SpeechPayload,
  SpeechTrigger,
  StageFrame,
  StageHandles,
} from "../../contract/types";
import { createSpeechPlayer } from "../speech/player";
import { bodyOf, faceOf } from "./character-body";
import { createSpeechSession } from "./speech-session";

type RuntimeDeps = {
  readonly canvas: HTMLElement;
  readonly audio: AudioPort;
  readonly rng: () => number;
  bubble(text: string, speaking: boolean): void;
  volume(): number;
  fetchSpeech(trigger: SpeechTrigger): Promise<SpeechPayload | null>;
  readonly instantText?: boolean;
};

export type CharacterRuntime = {
  start(): void;
  stop(): void;
  applyPresence(notice: PresenceNotice): void;
  requestSpeech(trigger: SpeechTrigger): void;
  pushSpeech(payload: SpeechPayload): void;
  playSpeech(payload: SpeechPayload): void;
  stopSpeech(): void;
  announce(text: string): void;
};

type Frame = (dtMs: number) => StageFrame;
type Halt = () => void;

const runOnAnimationFrames = (frame: Frame): Halt => {
  const lastMs: { current: number | null } = { current: null };
  const handle = { current: 0 };
  const step = (nowMs: number): void => {
    frame(lastMs.current === null ? 0 : nowMs - lastMs.current);
    lastMs.current = nowMs;
    handle.current = requestAnimationFrame(step);
  };
  handle.current = requestAnimationFrame(step);
  return () => cancelAnimationFrame(handle.current);
};

const runOnStage =
  (stage: StageHandles) =>
  (frame: Frame): Halt => {
    stage.run(frame);
    return () => stage.setVisible(false);
  };

export const createCharacterRuntime = (stage: StageHandles | null, deps: RuntimeDeps): CharacterRuntime => {
  const mode: { current: PresenceMode | null } = { current: null };
  const face = faceOf(stage);

  const player = createSpeechPlayer({
    mouth: face.mouth,
    expression: face.expression,
    bubble: deps.bubble,
    volume: deps.volume,
    audio: deps.audio,
    instantText: deps.instantText ?? false,
  });
  const session = createSpeechSession({
    player,
    fetchSpeech: deps.fetchSpeech,
    canSpeak: () => mode.current !== "hidden",
  });
  const body = bodyOf(stage, { rng: deps.rng, speech: session });
  const drive = stage === null ? runOnAnimationFrames : runOnStage(stage);
  const halt: { current: Halt } = { current: () => undefined };

  const frame: Frame = (dtMs) => {
    session.tick(dtMs);
    return body.step(dtMs);
  };

  const onCanvasClick = (event: MouseEvent): void => {
    if (mode.current !== "manual") return;
    const bounds = deps.canvas.getBoundingClientRect();
    body.click(event.clientX - bounds.left, event.clientY - bounds.top);
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (stage === null || mode.current === "hidden") return;
    const bounds = deps.canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    stage.rig.setPointer(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      ((event.clientY - bounds.top) / bounds.height) * 2 - 1,
    );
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
      window.addEventListener("pointermove", onPointerMove);
      deps.canvas.ownerDocument.addEventListener("visibilitychange", onVisibilityChange);
      onVisibilityChange();
      halt.current = drive(frame);
    },
    stop: () => {
      deps.canvas.removeEventListener("click", onCanvasClick);
      window.removeEventListener("pointermove", onPointerMove);
      deps.canvas.ownerDocument.removeEventListener("visibilitychange", onVisibilityChange);
      halt.current();
      halt.current = () => undefined;
      session.discard();
    },
    applyPresence: (notice) => {
      const previous = mode.current;
      mode.current = notice.mode;
      body.applyPresence(notice);
      if (notice.mode === "hidden") session.discard();
      if (notice.mode === "manual" && previous !== "manual") session.request({ kind: "greeting" });
    },
    requestSpeech: (trigger) => session.request(trigger),
    pushSpeech: (payload) => session.push(payload),
    playSpeech: (payload) => session.play(payload),
    stopSpeech: () => session.discard(),
    announce: (text) => session.announce(text),
  };
};
