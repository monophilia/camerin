import { PREFECTURES } from "../contract/types";
import type { Prefecture, Settings } from "../contract/types";

type Place = Settings["weather"];

export const samePlace = (a: Place, b: Place): boolean =>
  a.latitude === b.latitude && a.longitude === b.longitude && a.cityLabel === b.cityLabel;

export const prefectureOf = (place: { readonly latitude: number; readonly longitude: number }): Prefecture | null =>
  PREFECTURES.find((prefecture) => prefecture.latitude === place.latitude && prefecture.longitude === place.longitude) ?? null;
