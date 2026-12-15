import { ORCA_LINK } from "../../contract/types";
import type { OrcaLinkState } from "../../contract/types";

export const createLinkTracker = (
  clock: () => number,
): { touch(): void; setListening(on: boolean): void; state(): OrcaLinkState } => {
  const lastCallAt: { current: number | null } = { current: null };
  const listening = { current: false };
  return {
    touch: () => {
      lastCallAt.current = clock();
    },
    setListening: (on) => {
      listening.current = on;
    },
    state: () =>
      listening.current && lastCallAt.current !== null && clock() - lastCallAt.current <= ORCA_LINK.ttlMs
        ? "connected"
        : "disconnected",
  };
};
