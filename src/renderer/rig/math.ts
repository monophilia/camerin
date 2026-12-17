export type Point = readonly [number, number];

export type GridVertex = { readonly x: number; readonly y: number; readonly u: number; readonly v: number };

export const CLOSED_MOUTH_MAX_OPEN_Y = 0.04;
export const MOUTH_ALPHA_FULL_OPEN_Y = 0.14;

export const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

export const lerp = (from: number, to: number, t: number): number => from + (to - from) * clamp(t, 0, 1);

export const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

export const rotateAround = (x: number, y: number, cx: number, cy: number, rad: number): Point => {
  if (Math.abs(rad) < 1e-6) return [x, y];
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = x - cx;
  const dy = y - cy;
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
};

export const gridVertices = (rest: Float32Array, cols: number, rows: number): readonly GridVertex[] =>
  Array.from({ length: (cols + 1) * (rows + 1) }, (_, index) => ({
    x: rest[index * 2] ?? 0,
    y: rest[index * 2 + 1] ?? 0,
    u: (index % (cols + 1)) / cols,
    v: Math.floor(index / (cols + 1)) / rows,
  }));
