import { describe, expect, it } from "vitest";
import { LIPSYNC, TEXT_TIMING } from "../../../src/contract/types";
import type { PhonemeTimeline, VisemeWeights } from "../../../src/contract/types";
import {
  createAnalyserDriver,
  createTextDriver,
  createTimelineDriver,
  estimateTextDuration,
} from "../../../src/renderer/speech/lipsync";

const sum = (weights: VisemeWeights): number => Object.values(weights).reduce((total, weight) => total + weight, 0);

const analyse = (rms: number, lowEnergy: number, highEnergy: number): VisemeWeights =>
  createAnalyserDriver(() => ({ rms, lowEnergy, highEnergy })).sample(0);

describe("口形の駆動: 音量と帯域", () => {
  it("音量が下限なら口は閉じ、上限で中域なら viseme_aa が 1、高域が多ければ ee 0.6 と ih 0.4", () => {
    const silent = analyse(LIPSYNC.noiseFloorRms, 1, 1);
    const mid = analyse(LIPSYNC.fullOpenRms, 1, 1);
    const high = analyse(LIPSYNC.fullOpenRms, 1, 3);
    expect([sum(silent), mid.viseme_aa, [high.viseme_ee, high.viseme_ih]]).toEqual([0, 1, [0.6, 0.4]]);
  });

  it("低域が多ければ oh 0.6 と ou 0.4。高域の割合は highRatioFrom 以上で high、lowRatioTo 以下で low", () => {
    const low = analyse(LIPSYNC.fullOpenRms, 3, 1);
    const highEdge = analyse(LIPSYNC.fullOpenRms, 2, 3);
    const lowEdge = analyse(LIPSYNC.fullOpenRms, 13, 7);
    expect([[low.viseme_oh, low.viseme_ou], highEdge.viseme_ee, lowEdge.viseme_oh]).toEqual([[0.6, 0.4], 0.6, 0.6]);
  });

  it("開きは下限と上限の間で比例し、範囲の外では 0 と 1 に収まる", () => {
    const half = analyse((LIPSYNC.noiseFloorRms + LIPSYNC.fullOpenRms) / 2, 1, 1);
    const below = analyse(0, 1, 1);
    const above = analyse(LIPSYNC.fullOpenRms * 4, 1, 1);
    expect([half.viseme_aa, below.viseme_aa, above.viseme_aa]).toEqual([expect.closeTo(0.5, 5), 0, 1]);
  });
});

describe("口形の駆動: 音素の時刻表", () => {
  const timeline: PhonemeTimeline = {
    cues: [
      { startSec: 0, endSec: 0.1, viseme: "viseme_aa" },
      { startSec: 0.1, endSec: 0.2, viseme: "viseme_ih" },
    ],
  };

  it("音素の時刻表は、その時刻のキューの口形を 1 にし、最後のキューの後で終わる", () => {
    const driver = createTimelineDriver(timeline);
    expect([driver.sample(0.05).viseme_aa, driver.sample(0.15).viseme_ih, driver.finished(0.21)]).toEqual([1, 1, true]);
  });

  it("キューの無い時刻と rest のキューは口が閉じ、最後のキューが終わるまでは終わらない", () => {
    const driver = createTimelineDriver({ cues: [...timeline.cues, { startSec: 0.3, endSec: 0.4, viseme: "rest" }] });
    expect([sum(driver.sample(0.25)), sum(driver.sample(0.35)), driver.finished(0.39), driver.finished(0.4)]).toEqual([
      0,
      0,
      false,
      true,
    ]);
  });
});

describe("口形の駆動: 文字からの見積もり", () => {
  it("文字からの口形は、かなの母音で決まり、長さは文字の種類の合計", () => {
    const driver = createTextDriver("あい。");
    expect([driver.sample(0.01).viseme_aa, estimateTextDuration("あい。")]).toEqual([1, expect.closeTo(0.512, 5)]);
  });

  it("ひらがなもカタカナも母音の口形になり、かな以外は viseme_aa、母音の無い ん と っ・句読点・空白は口が閉じる", () => {
    const at = (text: string, sec: number): VisemeWeights => createTextDriver(text).sample(sec);
    const vowels = ["あ", "い", "う", "え", "お", "ア", "キ", "ク", "ケ", "コ"].map((kana) => {
      const weights = at(kana, 0.01);
      return [weights.viseme_aa, weights.viseme_ih, weights.viseme_ou, weights.viseme_ee, weights.viseme_oh];
    });
    const closed = ["ん", "ッ", "、", "。", " "].map((char) => sum(at(char, 0.01)));
    expect([vowels, at("漢", 0.01).viseme_aa, closed]).toEqual([
      [
        [1, 0, 0, 0, 0],
        [0, 1, 0, 0, 0],
        [0, 0, 1, 0, 0],
        [0, 0, 0, 1, 0],
        [0, 0, 0, 0, 1],
        [1, 0, 0, 0, 0],
        [0, 1, 0, 0, 0],
        [0, 0, 1, 0, 0],
        [0, 0, 0, 1, 0],
        [0, 0, 0, 0, 1],
      ],
      1,
      [0, 0, 0, 0, 0],
    ]);
  });

  it("長さは、母音・小さい文字・読点・句点・空白・それ以外の文字ごとの秒数の合計", () => {
    const expected =
      TEXT_TIMING.vowelSec + TEXT_TIMING.smallSec + TEXT_TIMING.commaSec + TEXT_TIMING.periodSec + TEXT_TIMING.spaceSec + TEXT_TIMING.restSec;
    expect([estimateTextDuration("あゃ、。 漢"), estimateTextDuration("")]).toEqual([expect.closeTo(expected, 9), 0]);
  });

  it("文字の駆動は、各文字の区間でその口形を返し、全文字の長さを過ぎると終わる", () => {
    const driver = createTextDriver("あい");
    const total = estimateTextDuration("あい");
    expect([
      driver.sample(TEXT_TIMING.vowelSec + 0.001).viseme_ih,
      driver.sample(total + 0.001).viseme_ih,
      driver.finished(total - 0.001),
      driver.finished(total),
    ]).toEqual([1, 0, false, true]);
  });
});
