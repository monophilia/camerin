import { DEFAULT_MODEL_LAYOUT, RIG_LAYOUT } from "../../../src/contract/types";

export type StageSize = { readonly width: number; readonly height: number };

export type HeadBox = { readonly top: number; readonly bottom: number };

export const headBoxAt = ({ width, height }: StageSize): HeadBox => {
  const framing = width < RIG_LAYOUT.narrowBelowPx ? "chest" : "waist";
  const { heightRatio, widthRatio } = RIG_LAYOUT.front[framing];
  const { refHeight, refWidth, bottomY } = DEFAULT_MODEL_LAYOUT.front[framing];
  const scale = Math.min((height * heightRatio) / refHeight, (width * widthRatio) / refWidth);
  const top = height - (bottomY - DEFAULT_MODEL_LAYOUT.hit.front.minY) * scale;
  const { minY, maxY } = DEFAULT_MODEL_LAYOUT.hit.peek;
  return { top, bottom: top + (maxY - minY) * scale };
};
