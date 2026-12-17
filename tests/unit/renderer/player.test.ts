import { describe, expect, it } from "vitest";
import { LIPSYNC } from "../../../src/contract/types";
import type { AudioPlayback, AudioPort, Expression, PhonemeTimeline, SpeechPayload, VisemeWeights } from "../../../src/contract/types";
import { createSpeechPlayer } from "../../../src/renderer/speech/player";
import { bandEnergy, rmsOf } from "../../../src/renderer/speech/web-audio";

type Energy = { readonly rms: number; readonly lowEnergy: number; readonly highEnergy: number };

const WAV = new Uint8Array([1, 2, 3]);

const OPEN_ENERGY: Energy = { rms: LIPSYNC.fullOpenRms, lowEnergy: 1, highEnergy: 1 };

const payloadOf = (overrides: Partial<SpeechPayload>): SpeechPayload => ({
  utteranceId: "u-1",
  text: "こんにちは",
  expression: "happy",
  origin: "fixed",
  wav: null,
  timeline: null,
  voiceStatus: "unavailable",
  ...overrides,
});

const isOpen = (weights: VisemeWeights): boolean => Object.values(weights).some((weight) => weight > 0);

const playbackOf = (durationSec: number, stops: number[], reads: number[]): AudioPlayback => ({
  durationSec,
  read: () => {
    reads.push(1);
    return OPEN_ENERGY;
  },
  stop: () => {
    stops.push(1);
  },
});

const createFakeAudio = (durationSec: number | null) => {
  const volumes: number[] = [];
  const stops: number[] = [];
  const reads: number[] = [];
  const audio: AudioPort = {
    start: async (_wav, volume) => {
      volumes.push(volume);
      return durationSec === null ? null : playbackOf(durationSec, stops, reads);
    },
  };
  return { audio, volumes, stops, reads };
};

const createHarness = (audio: AudioPort, volume = 0.8) => {
  const mouth: VisemeWeights[] = [];
  const expressions: Expression[] = [];
  const bubbles: [string, boolean][] = [];
  const player = createSpeechPlayer({
    mouth: (weights) => {
      mouth.push(weights);
    },
    expression: (value) => {
      expressions.push(value);
    },
    bubble: (text, speaking) => {
      bubbles.push([text, speaking]);
    },
    volume: () => volume,
    audio,
  });
  return { player, mouth, expressions, bubbles };
};

const deferred = <T>() => {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const advance = (player: { tick(dtMs: number): void }, totalMs: number, stepMs = 10): void => {
  for (const _ of Array.from({ length: Math.ceil(totalMs / stepMs) })) player.tick(stepMs);
};

describe("セリフの再生: 文字から", () => {
  it("音声の無いセリフは、文字から口を動かし、吹き出しの文字を送り、終わると口を閉じて表情を戻す", async () => {
    const { player, mouth, expressions, bubbles } = createHarness(createFakeAudio(null).audio);
    await player.play(payloadOf({}));
    advance(player, 1000);
    expect([mouth.some(isOpen), bubbles.at(-1), expressions.at(-1), player.speaking()]).toEqual([
      true,
      ["こんにちは", false],
      "neutral",
      false,
    ]);
  });

  it("吹き出しの文字は、見積もりの長さの半分の時点で、全文の半分ほどが先頭から出る", async () => {
    const text = "あああああああああ";
    const { player, bubbles } = createHarness(createFakeAudio(null).audio);
    await player.play(payloadOf({ text }));
    player.tick(430);
    const shown = bubbles.at(-1);
    expect([shown?.[1], text.startsWith(shown?.[0] ?? "x"), (shown?.[0].length ?? 0) >= 4, (shown?.[0].length ?? 99) <= 6]).toEqual([
      true,
      true,
      true,
      true,
    ]);
  });
});

describe("セリフの再生: 音声", () => {
  it("音声のあるセリフは、設定の音量で鳴らし、音量から口を動かす", async () => {
    const fake = createFakeAudio(0.25);
    const { player, mouth } = createHarness(fake.audio, 0.8);
    await player.play(payloadOf({ wav: WAV }));
    advance(player, 50);
    expect([fake.volumes.at(0), mouth.some(isOpen)]).toEqual([0.8, true]);
  });

  it("音声のあるセリフは、音声の長さが過ぎると終わる", async () => {
    const fake = createFakeAudio(0.25);
    const { player } = createHarness(fake.audio);
    await player.play(payloadOf({ wav: WAV }));
    advance(player, 200);
    const midway = player.speaking();
    advance(player, 100);
    expect([midway, player.speaking()]).toEqual([true, false]);
  });

  it("音声を鳴らせない時は、文字からの口パクに切り替えて最後まで進む", async () => {
    const { player, mouth } = createHarness(createFakeAudio(null).audio);
    await player.play(payloadOf({ wav: WAV }));
    advance(player, 1000);
    expect([mouth.some(isOpen), player.speaking()]).toEqual([true, false]);
  });

  it("音声を鳴らせない時は、時刻表があっても文字からの口パクに切り替えて最後まで進む", async () => {
    const timeline: PhonemeTimeline = { cues: [{ startSec: 0, endSec: 0.05, viseme: "viseme_ee" }] };
    const { player, mouth } = createHarness(createFakeAudio(null).audio);
    await player.play(payloadOf({ wav: WAV, timeline }));
    advance(player, 100);
    const midway = player.speaking();
    advance(player, 1000);
    expect([midway, mouth.some((weights) => weights.viseme_ee > 0), mouth.some((weights) => weights.viseme_oh > 0), player.speaking()]).toEqual([
      true,
      false,
      true,
      false,
    ]);
  });
});

describe("セリフの再生: 同時に鳴るのは 1 つ", () => {
  it("新しいセリフは前のセリフを止めてから始まる", async () => {
    const fake = createFakeAudio(1);
    const { player, bubbles } = createHarness(fake.audio);
    await player.play(payloadOf({ text: "一つ目", wav: WAV }));
    advance(player, 100);
    await player.play(payloadOf({ text: "二つ目" }));
    advance(player, 1000);
    expect([fake.stops.length, bubbles.at(-1)?.[0]]).toEqual([1, "二つ目"]);
  });

  it("前のセリフの音声の準備中に新しいセリフが来ても、前の音声は鳴らさず止める", async () => {
    const stops: number[] = [];
    const reads: number[] = [];
    const prepared = deferred<AudioPlayback | null>();
    const { player, bubbles } = createHarness({ start: () => prepared.promise });
    const first = player.play(payloadOf({ text: "一つ目", wav: WAV }));
    const second = player.play(payloadOf({ text: "二つ目" }));
    prepared.resolve(playbackOf(1, stops, reads));
    await Promise.all([first, second]);
    advance(player, 1000);
    expect([stops.length, reads.length, bubbles.at(-1)]).toEqual([1, 0, ["二つ目", false]]);
  });
});

describe("Web Audio の読み取り", () => {
  it("無音の波形の rms は 0、振幅 1 の矩形波の rms は 1", () => {
    const silence = new Float32Array(1024);
    const square = Float32Array.from({ length: 1024 }, (_, index) => (index % 2 === 0 ? 1 : -1));
    expect([rmsOf(silence), rmsOf(square)]).toEqual([0, 1]);
  });

  it("帯域のエネルギーは、帯域に入る周波数の成分の合計で、帯域の外は含めない", () => {
    const sampleRate = 48000;
    const decibels = Float32Array.from({ length: 512 }, (_, bin) => {
      const levels = new Map([
        [2, 0],
        [10, 0],
        [30, 0],
        [64, -10],
      ]);
      return levels.get(bin) ?? Number.NEGATIVE_INFINITY;
    });
    expect([
      bandEnergy(decibels, sampleRate, LIPSYNC.lowBandHz),
      bandEnergy(decibels, sampleRate, LIPSYNC.highBandHz),
    ]).toEqual([1, expect.closeTo(0.1, 5)]);
  });
});
