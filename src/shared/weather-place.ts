import type { Settings } from "../contract/types";

type Place = Settings["weather"];

export const samePlace = (a: Place, b: Place): boolean =>
  a.latitude === b.latitude && a.longitude === b.longitude && a.cityLabel === b.cityLabel;
