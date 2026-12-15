import { describe, expect, it } from "vitest";
import { buildGridMesh } from "../../../src/renderer/rig/mesh";

const BOUNDS = { x: 398, y: 304, w: 84, h: 42 };

describe("リグの格子", () => {
  it("tr-mesh-counts: 6 × 6 の格子は 49 頂点・216 添字で、四隅が bounds の四隅に一致する", () => {
    const mesh = buildGridMesh(BOUNDS, 6, 6);
    const vertexAt = (index: number): readonly [number | undefined, number | undefined] => [
      mesh.rest[index * 2],
      mesh.rest[index * 2 + 1],
    ];
    const corners = [vertexAt(0), vertexAt(6), vertexAt(42), vertexAt(48)];

    expect({ vertices: mesh.rest.length / 2, indices: mesh.indices.length, corners }).toEqual({
      vertices: 49,
      indices: 216,
      corners: [
        [398, 304],
        [482, 304],
        [398, 346],
        [482, 346],
      ],
    });
  });

  it("tr-mesh-uv: 1 × 1 の格子の UV は 0 と 1 だけ", () => {
    const mesh = buildGridMesh(BOUNDS, 1, 1);

    expect([...new Set(mesh.uvs)].sort()).toEqual([0, 1]);
  });
});
