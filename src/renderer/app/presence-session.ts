import { PRESENCE_SUSPEND_GAP_MS } from "../../contract/types";
import type {
  OrcaLinkState,
  PlatformPort,
  PresenceEffect,
  PresenceEvent,
  PresenceNotice,
  PresenceSample,
  PresenceState,
  RoomApi,
  StoreData,
  TrayCommand,
} from "../../contract/types";
import { trayTitleFor } from "../../shared/attention";
import { classifyIdleSample, reducePresence } from "../../shared/presence";

type PresenceDeps = {
  readonly platform: PlatformPort;
  readonly api: RoomApi;
  readonly doc: Document;
  now(): number;
  onNotice(notice: PresenceNotice): void;
};

export type PresenceSession = {
  current(): PresenceNotice;
  updateTray(store: StoreData, link: OrcaLinkState): void;
  close(): void;
};

const HIDDEN: PresenceState = { mode: "hidden", intent: "autonomous" };

const sameNotice = (a: PresenceNotice, b: PresenceNotice): boolean =>
  a.mode === b.mode && a.intent === b.intent && a.onBattery === b.onBattery;

export const createPresenceSession = (deps: PresenceDeps): PresenceSession => {
  const { platform, api, doc } = deps;
  const observesPresence = platform.capabilities().presence;
  const pageVisible = (): boolean => doc.visibilityState === "visible";
  const initial = observesPresence || !pageVisible() ? HIDDEN : reducePresence(HIDDEN, "open-manual").state;
  const state: { current: PresenceState } = { current: initial };
  const battery = { current: false };
  const lastSampleAt: { current: number | null } = { current: null };

  const notice = (): PresenceNotice => ({ ...state.current, onBattery: battery.current });
  const published: { current: PresenceNotice } = { current: notice() };

  const effects: Readonly<Record<PresenceEffect, () => Promise<void>>> = {
    none: () => Promise.resolve(),
    "show-inactive": () => platform.showWindow(false),
    "show-focus": () => platform.showWindow(true),
    hide: () => platform.hideWindow(),
  };

  const publish = (): void => {
    const next = notice();
    const before = published.current;
    if (sameNotice(next, before)) return;
    published.current = next;
    if (next.mode !== before.mode) api.sendPresence(next.mode);
    deps.onNotice(next);
  };

  const dispatch = (event: PresenceEvent): void => {
    const { state: next, effect } = reducePresence(state.current, event);
    state.current = next;
    if (observesPresence) void effects[effect]().catch(() => undefined);
    publish();
  };

  const receiveSample = (sample: PresenceSample): void => {
    const at = deps.now();
    const previous = lastSampleAt.current;
    lastSampleAt.current = at;
    battery.current = sample.onBattery;
    if (previous !== null && at - previous > PRESENCE_SUSPEND_GAP_MS) dispatch("suspend");
    dispatch(classifyIdleSample(sample.idleSeconds, sample.locked));
  };

  const trayCommands: Readonly<Record<TrayCommand, () => void>> = {
    open: () => dispatch("open-manual"),
    close: () => dispatch("close"),
    quit: () => void platform.quit().catch(() => undefined),
  };

  const observeWindow = (): void => {
    platform.onPresenceSample(receiveSample);
    platform.onTrayCommand((command) => trayCommands[command]());
    platform.onCloseRequested(() => dispatch("close"));
    platform.onSecondInstance(() => dispatch("open-manual"));
  };

  const observePage = (): void => {
    doc.addEventListener("visibilitychange", () => dispatch(pageVisible() ? "open-manual" : "close"));
  };

  (observesPresence ? observeWindow : observePage)();
  api.onAttention((attention) => {
    if (state.current.mode === "hidden") void platform.notify(attention).catch(() => undefined);
  });
  api.sendPresence(state.current.mode);

  return {
    current: notice,
    updateTray: (store, link) => {
      if (!platform.capabilities().tray) return;
      void platform.setTrayTitle(trayTitleFor(store, link)).catch(() => undefined);
    },
    close: () => {
      if (observesPresence) dispatch("close");
    },
  };
};
