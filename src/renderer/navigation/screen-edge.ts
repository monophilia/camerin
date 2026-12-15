import { NAVIGATION } from "../../contract/types";
import type { FloorPoint, Grid, PeekSide, Result, RoomLayout } from "../../contract/types";
import { cellOf, centerOf } from "./grid";

export const peekPoint = (
  layout: RoomLayout,
  side: PeekSide,
  z: number,
  aspect: number,
): Result<FloorPoint, "peek-unavailable"> => {
  const { camera } = layout;
  const frame: Grid = { ...layout.grid, blocked: [] };
  const halfFov = (camera.verticalFovDeg * Math.PI) / 360;
  const edge = (z - camera.position[2]) * Math.tan(halfFov) * aspect;
  const outward = edge + NAVIGATION.characterRadiusM + NAVIGATION.peekMarginM;
  const target = side === "right" ? outward : -outward;
  const index = (target - frame.originX) / NAVIGATION.cellSizeM - 0.5;
  const col = side === "right" ? Math.ceil(index) : Math.floor(index);
  const { x } = centerOf(frame, { col, row: cellOf(frame, { x: target, z }).row });
  const limit = (frame.cols * NAVIGATION.cellSizeM) / 2 - NAVIGATION.wallClearanceM;
  return Math.abs(x) > limit ? { ok: false, code: "peek-unavailable" } : { ok: true, value: { x, z } };
};
