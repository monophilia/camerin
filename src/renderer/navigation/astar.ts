import type { Cell, FloorPoint, Grid, Result } from "../../contract/types";
import { cellOf, centerOf, isCellWalkable } from "./grid";

type Frontier = { readonly cell: Cell; readonly cost: number; readonly score: number };

type Step = { readonly cell: Cell; readonly cost: number };

const NO_PATH = { ok: false, code: "nav-no-path" } as const;

const DIRECTIONS: readonly Cell[] = [
  { col: 1, row: 0 },
  { col: -1, row: 0 },
  { col: 0, row: 1 },
  { col: 0, row: -1 },
  { col: 1, row: 1 },
  { col: 1, row: -1 },
  { col: -1, row: 1 },
  { col: -1, row: -1 },
];

const keyOf = (grid: Grid, cell: Cell): number => cell.row * grid.cols + cell.col;

const octile = (a: Cell, b: Cell): number => {
  const colGap = Math.abs(a.col - b.col);
  const rowGap = Math.abs(a.row - b.row);
  return Math.max(colGap, rowGap) + (Math.SQRT2 - 1) * Math.min(colGap, rowGap);
};

const stepsFrom = (grid: Grid, cell: Cell): readonly Step[] =>
  DIRECTIONS.flatMap((direction) => {
    const next = { col: cell.col + direction.col, row: cell.row + direction.row };
    const diagonal = direction.col !== 0 && direction.row !== 0;
    const sides = diagonal ? [{ col: next.col, row: cell.row }, { col: cell.col, row: next.row }] : [];
    const passable = isCellWalkable(grid, next) && sides.every((side) => isCellWalkable(grid, side));
    return passable ? [{ cell: next, cost: diagonal ? Math.SQRT2 : 1 }] : [];
  });

const takeBest = (frontier: Frontier[]): Frontier | undefined => {
  const bestIndex = frontier.reduce(
    (best, entry, index) => (entry.score < (frontier[best]?.score ?? Number.POSITIVE_INFINITY) ? index : best),
    0,
  );
  return frontier.splice(bestIndex, 1)[0];
};

const trace = (grid: Grid, parents: ReadonlyMap<number, Cell>, cell: Cell, tail: readonly FloorPoint[] = []): readonly FloorPoint[] => {
  const trail = [centerOf(grid, cell), ...tail];
  const before = parents.get(keyOf(grid, cell));
  return before === undefined ? trail : trace(grid, parents, before, trail);
};

export const findPath = (grid: Grid, from: FloorPoint, to: FloorPoint): Result<readonly FloorPoint[], "nav-no-path"> => {
  const start = cellOf(grid, from);
  const goal = cellOf(grid, to);
  if (!isCellWalkable(grid, start) || !isCellWalkable(grid, goal)) return NO_PATH;

  const goalKey = keyOf(grid, goal);
  const costs = new Map<number, number>([[keyOf(grid, start), 0]]);
  const parents = new Map<number, Cell>();
  const expanded = new Set<number>();
  const frontier: Frontier[] = [{ cell: start, cost: 0, score: octile(start, goal) }];

  while (expanded.size < grid.cols * grid.rows) {
    const current = takeBest(frontier);
    if (current === undefined) return NO_PATH;
    const key = keyOf(grid, current.cell);
    if (expanded.has(key)) continue;
    if (key === goalKey) return { ok: true, value: trace(grid, parents, current.cell) };
    expanded.add(key);
    for (const step of stepsFrom(grid, current.cell)) {
      const nextKey = keyOf(grid, step.cell);
      const cost = current.cost + step.cost;
      if (expanded.has(nextKey) || cost >= (costs.get(nextKey) ?? Number.POSITIVE_INFINITY)) continue;
      costs.set(nextKey, cost);
      parents.set(nextKey, current.cell);
      frontier.push({ cell: step.cell, cost, score: cost + octile(step.cell, goal) });
    }
  }
  return NO_PATH;
};
