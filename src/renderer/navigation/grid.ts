import { NAVIGATION } from "../../contract/types";
import type { Cell, FloorPoint, FloorRect, Grid, RoomLayout } from "../../contract/types";

const isInsideExpanded = (point: FloorPoint, rect: FloorRect): boolean => {
  const margin = NAVIGATION.characterRadiusM;
  return (
    point.x > rect.x - margin &&
    point.x < rect.x + rect.width + margin &&
    point.z > rect.z - margin &&
    point.z < rect.z + rect.depth + margin
  );
};

export const cellOf = (grid: Grid, point: FloorPoint): Cell => ({
  col: Math.floor((point.x - grid.originX) / NAVIGATION.cellSizeM),
  row: Math.floor((point.z - grid.originZ) / NAVIGATION.cellSizeM),
});

export const centerOf = (grid: Grid, cell: Cell): FloorPoint => ({
  x: grid.originX + (cell.col + 0.5) * NAVIGATION.cellSizeM,
  z: grid.originZ + (cell.row + 0.5) * NAVIGATION.cellSizeM,
});

export const isCellWalkable = (grid: Grid, cell: Cell): boolean =>
  cell.col >= 0 &&
  cell.col < grid.cols &&
  cell.row >= 0 &&
  cell.row < grid.rows &&
  grid.blocked[cell.row * grid.cols + cell.col] === false;

export const buildGrid = (layout: RoomLayout): Grid => {
  const { cols, rows } = layout.grid;
  const footprints = layout.nodes.flatMap((node) => (node.footprint === null ? [] : [node.footprint]));
  const frame: Grid = { ...layout.grid, blocked: [] };
  const blocked = Array.from({ length: cols * rows }, (_, index) => {
    const center = centerOf(frame, { col: index % cols, row: Math.floor(index / cols) });
    return footprints.some((rect) => isInsideExpanded(center, rect));
  });
  return { ...frame, blocked };
};
