import type { AudioPlayback, AudioPort, Expression, LipSyncDriver, SpeechPayload, VisemeWeights } from "../../contract/types";
import { createAnalyserDriver, createTextDriver, createTimelineDriver, estimateTextDuration } from "./lipsync";

type SpeechPlayerPorts = {
  mouth(weights: VisemeWeights): void;
  expression(value: Expression): void;
  bubble(text: string, speaking: boolean): void;
  volume(): number;
  audio: AudioPort;
  readonly instantText?: boolean;
};

type SpeechPlayer = {
  play(payload: SpeechPayload): Promise<void>;
  tick(dtMs: number): void;
  speaking(): boolean;
  stop(): void;
};

type Line = {
  readonly payload: SpeechPayload;
  readonly playback: AudioPlayback | null;
  readonly driver: LipSyncDriver;
  readonly durationSec: number;
  readonly elapsedSec: number;
};

const CLOSED: VisemeWeights = { viseme_aa: 0, viseme_ih: 0, viseme_ou: 0, viseme_ee: 0, viseme_oh: 0 };

const driverOf = (payload: SpeechPayload, playback: AudioPlayback | null): LipSyncDriver => {
  if (playback === null) return createTextDriver(payload.text);
  if (payload.timeline !== null) return createTimelineDriver(payload.timeline);
  return createAnalyserDriver(() => playback.read());
};

const isFinished = (line: Line, elapsedSec: number): boolean =>
  line.durationSec <= 0 || (line.playback === null ? line.driver.finished(elapsedSec) : elapsedSec >= line.playback.durationSec);

const revealedText = (text: string, durationSec: number, elapsedSec: number): string => {
  const chars = [...text];
  const ratio = durationSec <= 0 ? 1 : Math.min(1, elapsedSec / durationSec);
  return chars.slice(0, Math.ceil(chars.length * ratio)).join("");
};

export const createSpeechPlayer = (ports: SpeechPlayerPorts): SpeechPlayer => {
  const lineRef: { current: Line | null } = { current: null };
  const generationRef = { current: 0 };

  const finish = (): void => {
    const line = lineRef.current;
    if (line === null) return;
    lineRef.current = null;
    line.playback?.stop();
    ports.mouth(CLOSED);
    ports.expression("neutral");
    ports.bubble(line.payload.text, false);
  };

  const stop = (): void => {
    generationRef.current += 1;
    finish();
  };

  const play = async (payload: SpeechPayload): Promise<void> => {
    stop();
    const generation = generationRef.current;
    const playback = payload.wav === null ? null : await ports.audio.start(payload.wav, ports.volume());
    if (generationRef.current !== generation) {
      playback?.stop();
      return;
    }
    ports.expression(payload.expression);
    lineRef.current = {
      payload,
      playback,
      driver: driverOf(payload, playback),
      durationSec: playback?.durationSec ?? (ports.instantText === true ? 0 : estimateTextDuration(payload.text)),
      elapsedSec: 0,
    };
  };

  const tick = (dtMs: number): void => {
    const line = lineRef.current;
    if (line === null) return;
    const elapsedSec = line.elapsedSec + dtMs / 1000;
    if (isFinished(line, elapsedSec)) {
      finish();
      return;
    }
    lineRef.current = { ...line, elapsedSec };
    ports.mouth(line.driver.sample(elapsedSec));
    ports.bubble(revealedText(line.payload.text, line.durationSec, elapsedSec), true);
  };

  return { play, tick, speaking: () => lineRef.current !== null, stop };
};
