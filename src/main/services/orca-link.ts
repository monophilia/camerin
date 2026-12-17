import { ORCA_LINK } from "../../contract/types";
import type { OrcaLinkState } from "../../contract/types";

export const createLinkTracker = (
  clock: () => number,
): {
  touch(): void;
  setListening(on: boolean): void;
  setCliOk(ok: boolean): void;
  cliOk(): boolean;
  mcpConnected(): boolean;
  state(): OrcaLinkState;
} => {
  const lastCallAt: { current: number | null } = { current: null };
  const listening = { current: false };
  const cliOk = { current: false };
  const mcpConnected = (): boolean =>
    listening.current && lastCallAt.current !== null && clock() - lastCallAt.current <= ORCA_LINK.ttlMs;
  return {
    touch: () => {
      lastCallAt.current = clock();
    },
    setListening: (on) => {
      listening.current = on;
    },
    setCliOk: (ok) => {
      cliOk.current = ok;
    },
    cliOk: () => cliOk.current,
    mcpConnected,
    state: () => (mcpConnected() || cliOk.current ? "connected" : "disconnected"),
  };
};
