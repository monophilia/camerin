import { RIG_LAYOUT } from "../../contract/types";
import type { Framing, FramingPreference, ModelLayout, PartBounds, RigModel, RigPose } from "../../contract/types";
import { clamp } from "./math";

export type StageView = { readonly width: number; readonly height: number; readonly bottomInset: number };

export type StageTransform = {
  readonly scale: number;
  readonly pivot: readonly [number, number];
  readonly anchor: readonly [number, number];
  readonly rotationRad: number;
  readonly flipX: 1 | -1;
  readonly sideBodyHeight: number;
};

type FramedModel = Pick<RigModel, "front" | "side" | "layout">;
type Placement = Pick<StageTransform, "scale" | "pivot" | "anchor">;
type LayoutKind = "front" | "peek" | "side";

const PEEK_BOTTOM_ANCHOR_X_RATIO = 0.5;

const autoFraming = (cssWidth: number): Framing => (cssWidth < RIG_LAYOUT.narrowBelowPx ? "chest" : "waist");

export const resolveFraming = (preference: FramingPreference, cssWidth: number): Framing =>
  preference === "auto" ? autoFraming(cssWidth) : preference;

const layoutKindOf = (pose: RigPose): LayoutKind => {
  if (pose.view !== "front") return "side";
  return pose.peekEdge === "none" ? "front" : "peek";
};

export const stageRotationRad = (pose: RigPose): number => {
  if (pose.view !== "front") return 0;
  switch (pose.peekEdge) {
    case "none":
      return (pose.bodyLeanDeg * Math.PI) / 180;
    case "left":
      return Math.PI * 0.5 + pose.peekTiltRad;
    case "right":
      return -Math.PI * 0.5 + pose.peekTiltRad;
    case "bottom":
      return pose.peekTiltRad;
  }
};

const frontPlacement = (pose: RigPose, framing: Framing, view: StageView, { front, layout }: FramedModel): Placement => {
  const { heightRatio, widthRatio } = RIG_LAYOUT.front[framing];
  const { refHeight, refWidth, bottomY } = layout.front[framing];
  const fit = Math.min((view.height * heightRatio) / refHeight, (view.width * widthRatio) / refWidth);
  return {
    scale: Math.max(RIG_LAYOUT.front.minScale, fit * pose.scaleMul),
    pivot: [front.canvasWidth * 0.5, bottomY],
    anchor: [view.width * pose.anchorXRatio, view.height + pose.offsetYPx],
  };
};

const peekAnchor = (pose: RigPose, view: StageView): readonly [number, number] => {
  const { edgeOverlapPx, side } = RIG_LAYOUT.peek;
  const sideY = view.height * side.anchorYRatio + pose.offsetYPx;
  switch (pose.peekEdge) {
    case "left":
      return [-edgeOverlapPx - pose.peekSlidePx, sideY];
    case "right":
      return [view.width + edgeOverlapPx + pose.peekSlidePx, sideY];
    default:
      return [
        view.width * PEEK_BOTTOM_ANCHOR_X_RATIO,
        view.height - Math.max(0, view.bottomInset) + edgeOverlapPx + pose.peekSlidePx + pose.offsetYPx,
      ];
  }
};

const peekPlacement = (pose: RigPose, view: StageView, { front, layout }: FramedModel): Placement => {
  const { bottom, side } = RIG_LAYOUT.peek;
  const { headRefSpan, clipY } = layout.peek;
  const headSpanPx =
    pose.peekEdge === "bottom"
      ? clamp(view.width * bottom.widthRatio, bottom.minPx, bottom.maxPx)
      : clamp(view.height * side.heightRatio, side.minPx, side.maxPx);
  return {
    scale: headSpanPx / headRefSpan,
    pivot: [front.canvasWidth * 0.5, clipY],
    anchor: peekAnchor(pose, view),
  };
};

const sidePlacement = (pose: RigPose, framing: Framing, view: StageView, { side, layout }: FramedModel): Placement => {
  const { minScale, maxScale, floorMarginPx, minFloorInsetPx } = RIG_LAYOUT.side;
  const floorMargin = view.bottomInset > 0 ? Math.max(minFloorInsetPx, view.bottomInset) : floorMarginPx;
  return {
    scale: clamp((view.height * layout.side.heightRatio[framing]) / side.bodyHeight, minScale, maxScale) * pose.scaleMul,
    pivot: [side.canvasWidth * 0.5, side.floorY],
    anchor: [view.width * pose.anchorXRatio, view.height - floorMargin + pose.offsetYPx],
  };
};

const placementOf = (pose: RigPose, framing: Framing, view: StageView, model: FramedModel): Placement => {
  switch (layoutKindOf(pose)) {
    case "front":
      return frontPlacement(pose, framing, view, model);
    case "peek":
      return peekPlacement(pose, view, model);
    case "side":
      return sidePlacement(pose, framing, view, model);
  }
};

export const stageTransform = (pose: RigPose, framing: Framing, view: StageView, model: FramedModel): StageTransform => ({
  ...placementOf(pose, framing, view, model),
  rotationRad: stageRotationRad(pose),
  flipX: pose.view === "side_left" ? -1 : 1,
  sideBodyHeight: model.side.bodyHeight,
});

const toScreen = (transform: StageTransform, x: number, y: number): readonly [number, number] => {
  const relX = (x - transform.pivot[0]) * transform.flipX;
  const relY = y - transform.pivot[1];
  const cos = Math.cos(transform.rotationRad);
  const sin = Math.sin(transform.rotationRad);
  return [
    transform.anchor[0] + (relX * cos - relY * sin) * transform.scale,
    transform.anchor[1] + (relX * sin + relY * cos) * transform.scale,
  ];
};

type RigHitArea = { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number };

const rigHitArea = (kind: "front" | "peek", framing: Framing, { front, peek }: ModelLayout["hit"]): RigHitArea =>
  kind === "peek" ? peek : { ...front, maxY: front.maxY[framing] };

const paddedFrontHit = (kind: "front" | "peek", framing: Framing, transform: StageTransform, layout: ModelLayout): PartBounds => {
  const { minX, maxX, minY, maxY } = rigHitArea(kind, framing, layout.hit);
  const corners = [
    toScreen(transform, minX, minY),
    toScreen(transform, maxX, minY),
    toScreen(transform, minX, maxY),
    toScreen(transform, maxX, maxY),
  ];
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const { padXPx, padYPx } = RIG_LAYOUT.hit;
  return {
    x: Math.min(...xs) - padXPx,
    y: Math.min(...ys) - padYPx,
    w: Math.max(...xs) - Math.min(...xs) + padXPx * 2,
    h: Math.max(...ys) - Math.min(...ys) + padYPx * 2,
  };
};

const sideHit = (transform: StageTransform, layout: ModelLayout): PartBounds => {
  const halfWidth = transform.pivot[0] * 2 * layout.hit.sideHalfWidthRatio * transform.scale;
  const top = transform.anchor[1] - transform.sideBodyHeight * transform.scale - RIG_LAYOUT.hit.padYPx;
  return {
    x: transform.anchor[0] - halfWidth,
    y: top,
    w: halfWidth * 2,
    h: transform.anchor[1] + RIG_LAYOUT.hit.padYPx - top,
  };
};

export const hitRect = (pose: RigPose, framing: Framing, transform: StageTransform, layout: ModelLayout): PartBounds | null => {
  if (!pose.visible) return null;
  const kind = layoutKindOf(pose);
  return kind === "side" ? sideHit(transform, layout) : paddedFrontHit(kind, framing, transform, layout);
};
