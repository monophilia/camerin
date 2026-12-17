import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY_ORCA, EMPTY_STORE, PRESENCE_SUSPEND_GAP_MS, TRAY } from "../../../src/contract/types";
import type {
  AttentionNotice,
  OrcaNotice,
  PlatformCapabilities,
  PlatformPort,
  PresenceNotice,
  PresenceSample,
  RoomApi,
  StoreData,
  TrayCommand,
} from "../../../src/contract/types";
import { createPresenceSession } from "../../../src/renderer/app/presence-session";

const DESKTOP: PlatformCapabilities = {
  presence: true,
  tray: true,
  localRelay: true,
  openModelsFolder: true,
  openOrcaApp: true,
  windowControl: true,
};

const MOBILE: PlatformCapabilities = {
  presence: false,
  tray: false,
  localRelay: false,
  openModelsFolder: false,
  openOrcaApp: false,
  windowControl: false,
};

const UNREACHABLE = { ok: false, code: "relay-unreachable" } as const;

const NEEDS_YOU: AttentionNotice = { kind: "needs-you", title: "確認してください", body: null };

const AT = "2026-12-17T09:00:00.000Z";

const sampleOf = (idleSeconds: number, onBattery = false): PresenceSample => ({ idleSeconds, locked: false, onBattery });

const unreadNotice = (id: string): OrcaNotice => ({ id, kind: "info", title: id, body: null, itemNumber: null, createdAt: AT, read: false });

const storeWithUnread = (count: number): StoreData => ({
  ...EMPTY_STORE,
  orca: { ...EMPTY_ORCA, notices: Array.from({ length: count }, (_, index) => unreadNotice(`n${index}`)) },
});

const createHarness = (capabilities: PlatformCapabilities) => {
  const calls: string[] = [];
  const sent: string[] = [];
  const notified: AttentionNotice[] = [];
  const titles: string[] = [];
  const notices: PresenceNotice[] = [];
  const clock = { nowMs: 0 };
  const listeners = {
    sample: [] as ((sample: PresenceSample) => void)[],
    tray: [] as ((command: TrayCommand) => void)[],
    close: [] as (() => void)[],
    second: [] as (() => void)[],
    attention: [] as ((notice: AttentionNotice) => void)[],
  };
  const platform: PlatformPort = {
    kind: capabilities.presence ? "desktop" : "mobile",
    capabilities: () => capabilities,
    loadConnection: async () => ({ ok: true, value: null }),
    saveConnection: async () => ({ ok: true, value: true }),
    relayEndpoint: async () => ({ ok: true, value: null }),
    fetch: async () => new Response(null, { status: 404 }),
    openSocket: async () => UNREACHABLE,
    onPresenceSample: (listener) => {
      listeners.sample.push(listener);
    },
    onTrayCommand: (listener) => {
      listeners.tray.push(listener);
    },
    onCloseRequested: (listener) => {
      listeners.close.push(listener);
    },
    onSecondInstance: (listener) => {
      listeners.second.push(listener);
    },
    showWindow: async (focus) => {
      calls.push(`show:${focus}`);
    },
    hideWindow: async () => {
      calls.push("hide");
    },
    setTrayTitle: async (title) => {
      titles.push(title);
      calls.push(`tray:${title}`);
    },
    notify: async (notice) => {
      notified.push(notice);
    },
    openExternal: async () => ({ ok: false, code: "open-failed" }),
    openOrcaApp: async () => ({ ok: false, code: "orca-app-missing" }),
    openModelsFolder: async () => ({ ok: false, code: "model-folder-failed" }),
    copyText: async () => false,
    quit: async () => {
      calls.push("quit");
    },
  };
  const api: RoomApi = {
    storeSnapshot: async () => UNREACHABLE,
    storeMutate: async () => UNREACHABLE,
    speechRequest: async () => UNREACHABLE,
    weatherGet: async () => UNREACHABLE,
    newsRaw: async () => UNREACHABLE,
    mcpInfo: async () => UNREACHABLE,
    mcpRegenerateToken: async () => UNREACHABLE,
    clientReady: async () => UNREACHABLE,
    orcaSendChat: async () => UNREACHABLE,
    orcaAnswer: async () => UNREACHABLE,
    orcaSendTodo: async () => UNREACHABLE,
    orcaWatchChat: async () => UNREACHABLE,
    placeLookupPostal: async () => UNREACHABLE,
    ttsInstallStatus: async () => UNREACHABLE,
    ttsInstallStart: async () => UNREACHABLE,
    ttsInstallCancel: async () => UNREACHABLE,
    ttsInstallRemove: async () => UNREACHABLE,
    modelList: async () => UNREACHABLE,
    fetchAsset: async () => UNREACHABLE,
    sendPresence: (mode) => {
      sent.push(mode);
      calls.push(`presence:${mode}`);
    },
    sendWatch: () => undefined,
    onConnectionChanged: () => undefined,
    onTtsInstallChanged: () => () => undefined,
    onLinkChanged: () => undefined,
    onStoreChanged: () => undefined,
    onSpeechPush: () => undefined,
    onAttention: (listener) => {
      listeners.attention.push(listener);
    },
  };
  const session = createPresenceSession({
    platform,
    api,
    doc: document,
    now: () => clock.nowMs,
    onNotice: (notice) => {
      notices.push(notice);
    },
  });
  const emit = {
    sample: (sample: PresenceSample): void => {
      for (const listener of listeners.sample) listener(sample);
    },
    tray: (command: TrayCommand): void => {
      for (const listener of listeners.tray) listener(command);
    },
    close: (): void => {
      for (const listener of listeners.close) listener();
    },
    second: (): void => {
      for (const listener of listeners.second) listener();
    },
    attention: (notice: AttentionNotice): void => {
      for (const listener of listeners.attention) listener(notice);
    },
  };
  const reset = (): void => {
    calls.length = 0;
    sent.length = 0;
    notices.length = 0;
  };
  return { session, calls, sent, notified, titles, notices, clock, emit, reset };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("在席: デスクトップ", () => {
  it("tw-presence: 無操作 300 秒の sample で showWindow(false) と sendPresence(auto)、続けて 5 秒の sample で hideWindow と hidden になる。電源の変化は在席を送らずに画面へ知らせる", () => {
    const h = createHarness(DESKTOP);
    const initial = h.session.current();
    h.reset();
    h.emit.sample(sampleOf(300));
    h.emit.sample(sampleOf(300, true));
    h.emit.sample(sampleOf(5, true));
    expect(h.calls).toEqual(["show:false", "presence:auto", "hide", "presence:hidden"]);
    expect({ initial, notices: h.notices, current: h.session.current() }).toEqual({
      initial: { mode: "hidden", intent: "autonomous", onBattery: false },
      notices: [
        { mode: "auto", intent: "autonomous", onBattery: false },
        { mode: "auto", intent: "autonomous", onBattery: true },
        { mode: "hidden", intent: "autonomous", onBattery: true },
      ],
      current: { mode: "hidden", intent: "autonomous", onBattery: true },
    });
  });

  it("tw-presence: トレイの open と 2 つ目の起動は showWindow(true) と manual、ウィンドウを閉じる操作とトレイの close は hideWindow と hidden、トレイの quit は platform.quit", () => {
    const h = createHarness(DESKTOP);
    h.reset();
    h.emit.tray("open");
    h.emit.close();
    h.emit.second();
    h.emit.tray("close");
    h.emit.tray("quit");
    expect(h.calls).toEqual([
      "show:true",
      "presence:manual",
      "hide",
      "presence:hidden",
      "show:true",
      "presence:manual",
      "hide",
      "presence:hidden",
      "quit",
    ]);
  });

  it("tw-presence-suspend: manual の時、前の sample から 29999ms で届いた sample では替わらず、30001ms で届いた sample の前に suspend を当てて hideWindow と hidden になる", () => {
    const h = createHarness(DESKTOP);
    h.emit.tray("open");
    h.emit.sample(sampleOf(5));
    h.reset();
    h.clock.nowMs += PRESENCE_SUSPEND_GAP_MS - 1;
    h.emit.sample(sampleOf(5));
    const afterShortGap = [...h.calls];
    h.clock.nowMs += PRESENCE_SUSPEND_GAP_MS + 1;
    h.emit.sample(sampleOf(5));
    expect({ afterShortGap, calls: h.calls }).toEqual({ afterShortGap: [], calls: ["hide", "presence:hidden"] });
  });

  it("tw-attention: 在席が hidden の時の attention は platform.notify を 1 回呼び、manual の時は呼ばない。トレイの題は接続中の未読 2 で「部屋 2」、未接続なら件数を出さない", () => {
    const h = createHarness(DESKTOP);
    h.emit.attention(NEEDS_YOU);
    h.emit.tray("open");
    h.emit.attention(NEEDS_YOU);
    h.session.updateTray(storeWithUnread(2), "connected");
    h.session.updateTray(storeWithUnread(2), "disconnected");
    expect(h.notified).toHaveLength(1);
    expect({ notified: h.notified, titles: h.titles }).toEqual({ notified: [NEEDS_YOU], titles: [`${TRAY.shortLabel} 2`, TRAY.shortLabel] });
  });
});

describe("在席: モバイル", () => {
  it("tw-presence-mobile: capabilities.presence が false の時、ページが見えていれば manual、見えなくなれば hidden を送り、showWindow・hideWindow・setTrayTitle を呼ばない", () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const h = createHarness(MOBILE);
    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    h.emit.sample(sampleOf(300));
    h.emit.tray("open");
    h.emit.second();
    h.session.updateTray(storeWithUnread(2), "connected");
    expect(h.sent).toEqual(["manual", "hidden"]);
    expect({ calls: h.calls.filter((call) => !call.startsWith("presence:")), titles: h.titles }).toEqual({ calls: [], titles: [] });
  });
});
