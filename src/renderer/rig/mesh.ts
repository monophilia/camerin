import type { PartBounds } from "../../contract/types";

export type GridMesh = {
  readonly rest: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint16Array;
};

const range = (count: number): readonly number[] => Array.from({ length: count }, (_, index) => index);

export const buildGridMesh = (bounds: PartBounds, cols: number, rows: number): GridMesh => {
  const vertices = range(rows + 1).flatMap((row) => range(cols + 1).map((col) => ({ u: col / cols, v: row / rows })));
  const triangles = range(rows).flatMap((row) =>
    range(cols).flatMap((col) => {
      const topLeft = row * (cols + 1) + col;
      const topRight = topLeft + 1;
      const bottomLeft = topLeft + cols + 1;
      const bottomRight = bottomLeft + 1;
      return [topLeft, bottomLeft, topRight, topRight, bottomLeft, bottomRight];
    }),
  );
  return {
    rest: Float32Array.from(vertices.flatMap(({ u, v }) => [bounds.x + u * bounds.w, bounds.y + v * bounds.h])),
    uvs: Float32Array.from(vertices.flatMap(({ u, v }) => [u, v])),
    indices: Uint16Array.from(triangles),
  };
};
