import { BAND_VISEME_MIX, LIPSYNC, TEXT_TIMING } from "../../contract/types";
import type { LipSyncDriver, PhonemeTimeline, Viseme, VisemeWeights } from "../../contract/types";

type VisemeMix = Partial<Record<Viseme, number>>;

type EnergyReading = { readonly rms: number; readonly lowEnergy: number; readonly highEnergy: number };

type Timing = { readonly sec: number; readonly weights: VisemeWeights };

type Segment = { readonly startSec: number; readonly endSec: number; readonly weights: VisemeWeights };

const blend = (mix: VisemeMix, scale: number): VisemeWeights => ({
  viseme_aa: (mix.viseme_aa ?? 0) * scale,
  viseme_ih: (mix.viseme_ih ?? 0) * scale,
  viseme_ou: (mix.viseme_ou ?? 0) * scale,
  viseme_ee: (mix.viseme_ee ?? 0) * scale,
  viseme_oh: (mix.viseme_oh ?? 0) * scale,
});

const CLOSED = blend({}, 0);

const only = (viseme: Viseme): VisemeWeights => blend({ [viseme]: 1 }, 1);

const openness = (rms: number): number =>
  Math.min(1, Math.max(0, (rms - LIPSYNC.noiseFloorRms) / (LIPSYNC.fullOpenRms - LIPSYNC.noiseFloorRms)));

const bandOf = (lowEnergy: number, highEnergy: number): keyof typeof BAND_VISEME_MIX => {
  const total = lowEnergy + highEnergy;
  if (total <= 0) return "mid";
  const highRatio = highEnergy / total;
  if (highRatio >= LIPSYNC.highRatioFrom) return "high";
  if (highRatio <= LIPSYNC.lowRatioTo) return "low";
  return "mid";
};

export const createAnalyserDriver = (read: () => EnergyReading): LipSyncDriver => ({
  sample: () => {
    const { rms, lowEnergy, highEnergy } = read();
    return blend(BAND_VISEME_MIX[bandOf(lowEnergy, highEnergy)], openness(rms));
  },
  finished: () => false,
});

export const createTimelineDriver = (timeline: PhonemeTimeline): LipSyncDriver => {
  const endSec = timeline.cues.at(-1)?.endSec ?? 0;
  return {
    sample: (elapsedSec) => {
      const cue = timeline.cues.find((candidate) => candidate.startSec <= elapsedSec && elapsedSec < candidate.endSec);
      return cue === undefined || cue.viseme === "rest" ? CLOSED : only(cue.viseme);
    },
    finished: (elapsedSec) => elapsedSec >= endSec,
  };
};

const VOWEL_KANA: readonly { readonly viseme: Viseme; readonly regular: string; readonly small: string }[] = [
  { viseme: "viseme_aa", regular: "あかさたなはまやらわがざだばぱ", small: "ぁゃゎ" },
  { viseme: "viseme_ih", regular: "いきしちにひみりぎじぢびぴ", small: "ぃ" },
  { viseme: "viseme_ou", regular: "うくすつぬふむゆるぐずづぶぷゔ", small: "ぅゅ" },
  { viseme: "viseme_ee", regular: "えけせてねへめれげぜでべぺ", small: "ぇ" },
  { viseme: "viseme_oh", regular: "おこそとのほもよろをごぞどぼぽ", small: "ぉょ" },
];

const kanaEntries = (viseme: Viseme, chars: string, sec: number) =>
  [...chars].map((char) => [char, { viseme, sec }] as const);

const KANA = new Map(
  VOWEL_KANA.flatMap(({ viseme, regular, small }) => [
    ...kanaEntries(viseme, regular, TEXT_TIMING.vowelSec),
    ...kanaEntries(viseme, small, TEXT_TIMING.smallSec),
  ]),
);

const HIRAGANA_FROM_KATAKANA = 0x60;

const toHiragana = (char: string): string => {
  const code = char.codePointAt(0) ?? 0;
  return code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - HIRAGANA_FROM_KATAKANA) : char;
};

const timingOf = (char: string): Timing => {
  const hiragana = toHiragana(char);
  const kana = KANA.get(hiragana);
  if (kana !== undefined) return { sec: kana.sec, weights: only(kana.viseme) };
  if ("、，,".includes(char)) return { sec: TEXT_TIMING.commaSec, weights: CLOSED };
  if ("。．.！？!?".includes(char)) return { sec: TEXT_TIMING.periodSec, weights: CLOSED };
  if (/\s/u.test(char)) return { sec: TEXT_TIMING.spaceSec, weights: CLOSED };
  if ("んっ".includes(hiragana)) return { sec: TEXT_TIMING.restSec, weights: CLOSED };
  return { sec: TEXT_TIMING.restSec, weights: only("viseme_aa") };
};

const segmentsOf = (text: string): readonly Segment[] =>
  [...text].reduce<readonly Segment[]>((done, char) => {
    const { sec, weights } = timingOf(char);
    const startSec = done.at(-1)?.endSec ?? 0;
    return [...done, { startSec, endSec: startSec + sec, weights }];
  }, []);

export const estimateTextDuration = (text: string): number => segmentsOf(text).at(-1)?.endSec ?? 0;

export const createTextDriver = (text: string): LipSyncDriver => {
  const segments = segmentsOf(text);
  const endSec = segments.at(-1)?.endSec ?? 0;
  return {
    sample: (elapsedSec) =>
      segments.find((segment) => segment.startSec <= elapsedSec && elapsedSec < segment.endSec)?.weights ?? CLOSED,
    finished: (elapsedSec) => elapsedSec >= endSec,
  };
};
