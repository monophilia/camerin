import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, PREFECTURES } from "../../../src/contract/types";
import type { Settings } from "../../../src/contract/types";
import { prefectureOf, samePlace } from "../../../src/shared/weather-place";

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

describe("座標からの都道府県の引き当て", () => {
  it("ts-prefecture-of: PREFECTURES の座標はその都道府県を返し、既定の東京（35.68, 139.76）は null を返す", () => {
    expect([prefectureOf({ latitude: 43.0642, longitude: 141.3469 })?.name, prefectureOf(DEFAULT_SETTINGS.weather)]).toEqual(["北海道", null]);
  });

  it("PREFECTURES のどの都道府県も、自分の座標で自分自身に引き当たる", () => {
    expect(PREFECTURES.map((prefecture) => prefectureOf(prefecture)?.code)).toEqual(PREFECTURES.map((prefecture) => prefecture.code));
  });

  it("緯度と経度の両方が一致する時だけ引き当たり、片方だけの一致やわずかな差は null を返す", () => {
    const hokkaido = { latitude: 43.0642, longitude: 141.3469 };
    const places = [
      { ...hokkaido, longitude: 141.0 },
      { ...hokkaido, latitude: 43.0 },
      { latitude: hokkaido.latitude + 0.0001, longitude: hokkaido.longitude },
    ];
    expect(places.map(prefectureOf)).toEqual([null, null, null]);
  });
});
