export type Bounds = { readonly min: number; readonly max: number; readonly integer: boolean };

export const PORT_BOUNDS: Bounds = { min: 1, max: 65535, integer: true };
export const STYLE_BOUNDS: Bounds = { min: 0, max: Number.MAX_SAFE_INTEGER, integer: true };
export const VOLUME_BOUNDS: Bounds = { min: 0, max: 1, integer: false };
export const LATITUDE_BOUNDS: Bounds = { min: -90, max: 90, integer: false };
export const LONGITUDE_BOUNDS: Bounds = { min: -180, max: 180, integer: false };

export const isWithinBounds = (value: number, bounds: Bounds): boolean =>
  Number.isFinite(value) && value >= bounds.min && value <= bounds.max && (!bounds.integer || Number.isInteger(value));
