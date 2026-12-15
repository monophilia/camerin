import { describe, expect, it } from "vitest";
import type { Settings } from "../../../src/contract/types";
import { samePlace } from "../../../src/shared/weather-place";

type Place = Settings["weather"];

const TOKYO: Place = { latitude: 35.68, longitude: 139.76, cityLabel: "東京" };

describe("天気の地点の同一判定", () => {
  it("緯度・経度・都市名のすべてが同じ時だけ、同じ地点になる", () => {
    const differing: readonly Place[] = [
      { ...TOKYO, latitude: 34.69 },
      { ...TOKYO, longitude: 135.5 },
      { ...TOKYO, cityLabel: "大阪" },
    ];
    expect({ same: samePlace(TOKYO, { ...TOKYO }), differing: differing.map((place) => samePlace(TOKYO, place)) }).toEqual({
      same: true,
      differing: [false, false, false],
    });
  });
});
