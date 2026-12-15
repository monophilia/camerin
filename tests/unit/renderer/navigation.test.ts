import { describe, expect, it } from "vitest";
import { DEFAULT_ROOM_LAYOUT } from "../../../src/contract/types";
import type { FloorPoint, Grid } from "../../../src/contract/types";
import { findPath } from "../../../src/renderer/navigation/astar";
import { buildGrid, cellOf, centerOf, isCellWalkable } from "../../../src/renderer/navigation/grid";
import { peekPoint } from "../../../src/renderer/navigation/screen-edge";

const isWalkable = (grid: Grid, point: FloorPoint): boolean => isCellWalkable(grid, cellOf(grid, point));

const isBlocked = (grid: Grid, point: FloorPoint): boolean => !isWalkable(grid, point);

const gridOf = (rows: readonly string[]): Grid => ({
  originX: 0,
  originZ: 0,
  cols: rows[0]?.length ?? 0,
  rows: rows.length,
  blocked: rows.flatMap((row) => [...row].map((symbol) => symbol === "#")),
});

const centerAt = (grid: Grid, col: number, row: number): FloorPoint => centerOf(grid, { col, row });

describe("grid", () => {
  it("ts-grid-blocked: 家具の矩形を半径ぶん広げた内側のセルは通れず、境界上のセルは通れる", () => {
    const grid = buildGrid(DEFAULT_ROOM_LAYOUT);
    const inside = { x: 1.875, z: 2.375 };
    const onEdge = { x: 1.875, z: 2.125 };

    expect([isBlocked(grid, inside), isBlocked(grid, onEdge)]).toEqual([true, false]);
  });

  it("ts-grid-outside: グリッドの外の点は通れない", () => {
    const grid = buildGrid(DEFAULT_ROOM_LAYOUT);

    expect(isWalkable(grid, { x: 99, z: 99 })).toBe(false);
  });
});

describe("astar", () => {
  it("ts-astar-path: 正面から椅子の手前までの経路は、通れるセルだけを通り、椅子の手前で終わる", () => {
    const grid = buildGrid(DEFAULT_ROOM_LAYOUT);

    const path = findPath(grid, DEFAULT_ROOM_LAYOUT.frontSpot, { x: 2.625, z: 2.625 });

    expect([path.ok && path.value.every((p) => isWalkable(grid, p)), path.ok && path.value.at(-1)]).toEqual([
      true,
      { x: 2.625, z: 2.625 },
    ]);
  });

  it("ts-astar-no-path: 障害物に囲まれた行き先は nav-no-path", () => {
    const walledGrid = gridOf([".....", ".###.", ".#.#.", ".###.", "....."]);

    const result = findPath(walledGrid, centerAt(walledGrid, 0, 0), centerAt(walledGrid, 2, 2));

    expect(result).toEqual({ ok: false, code: "nav-no-path" });
  });

  it.each([
    { side: "横の隣が通れない", rows: [".#", ".."] },
    { side: "縦の隣が通れない", rows: ["..", "#."] },
  ])("ts-astar-corner: 斜めの移動は、両隣のどちらかが通れない角を抜けない（$side）", ({ rows }) => {
    const grid = gridOf(rows);

    const path = findPath(grid, centerAt(grid, 0, 0), centerAt(grid, 1, 1));

    expect(path.ok && path.value.length).toBe(3);
  });
});

describe("screen-edge", () => {
  it("ts-screen-edge: 横縦比 16:10 の覗き込みの立ち位置は、右が x = 3.125、左が x = -3.125", () => {
    const right = peekPoint(DEFAULT_ROOM_LAYOUT, "right", 0.375, 1.6);
    const left = peekPoint(DEFAULT_ROOM_LAYOUT, "left", 0.375, 1.6);

    expect([right, left]).toEqual([
      { ok: true, value: { x: 3.125, z: 0.375 } },
      { ok: true, value: { x: -3.125, z: 0.375 } },
    ]);
  });

  it("ts-screen-edge-wide: 横縦比 3 では立ち位置が壁の外になり、peek-unavailable", () => {
    expect(peekPoint(DEFAULT_ROOM_LAYOUT, "right", 0.375, 3)).toEqual({ ok: false, code: "peek-unavailable" });
  });
});
