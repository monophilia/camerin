import { BLINK } from "../../contract/types";

export type BlinkState = { readonly intervalSec: number; readonly elapsedSec: number };

const nextInterval = (rng: () => number): number =>
  BLINK.minIntervalSec + rng() * (BLINK.maxIntervalSec - BLINK.minIntervalSec);

const closedAt = (state: BlinkState): number => {
  const progress = (state.elapsedSec - state.intervalSec) / BLINK.closeSec;
  return progress <= 0 ? 0 : Math.max(0, 1 - Math.abs(2 * progress - 1));
};

export const initialBlink = (rng: () => number): BlinkState => ({ intervalSec: nextInterval(rng), elapsedSec: 0 });

export const stepBlink = (state: BlinkState, dtMs: number, rng: () => number): { state: BlinkState; closed: number } => {
  const elapsedSec = state.elapsedSec + dtMs / 1000;
  if (elapsedSec >= state.intervalSec + BLINK.closeSec) return { state: initialBlink(rng), closed: 0 };
  const next = { ...state, elapsedSec };
  return { state: next, closed: closedAt(next) };
};
