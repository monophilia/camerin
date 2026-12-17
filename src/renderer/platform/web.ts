import type {
  AttentionNotice,
  ConnectionConfig,
  PlatformCapabilities,
  PlatformPort,
  PlatformSocket,
  PresenceSample,
  RelayEndpoint,
  TrayCommand,
} from "../../contract/types";
import { isHttpsUrl } from "../../shared/https-url";

export type CamerinTestHook = {
  readonly emitPresence: (sample: PresenceSample) => void;
  readonly emitTray: (command: TrayCommand) => void;
  readonly emitClose: () => void;
  readonly calls: {
    readonly showWindow: { readonly focus: boolean }[];
    readonly hideWindow: null[];
    readonly notify: AttentionNotice[];
    readonly openExternal: string[];
    readonly setTrayTitle: string[];
  };
};

declare global {
  interface Window {
    __camerinTest?: CamerinTestHook;
  }
}

const CAPABILITIES: PlatformCapabilities = {
  presence: true,
  tray: false,
  localRelay: false,
  openModelsFolder: false,
  openOrcaApp: false,
  windowControl: true,
};

const readEndpoint = (win: Window): RelayEndpoint | null => {
  const params = new URLSearchParams(win.location.hash.slice(1));
  const baseUrl = params.get("relay");
  const token = params.get("token");
  win.history.replaceState(null, "", win.location.pathname + win.location.search);
  return baseUrl === null || token === null ? null : { baseUrl, token };
};

const fanOut = <T>(listeners: readonly ((value: T) => void)[], value: T): void => {
  for (const listener of listeners) {
    listener(value);
  }
};

export const createWebPlatform = (win: Window): PlatformPort => {
  const endpoint = readEndpoint(win);
  const presence: ((sample: PresenceSample) => void)[] = [];
  const tray: ((command: TrayCommand) => void)[] = [];
  const closeRequested: ((value: null) => void)[] = [];
  const calls: CamerinTestHook["calls"] = { showWindow: [], hideWindow: [], notify: [], openExternal: [], setTrayTitle: [] };
  const hook: CamerinTestHook = {
    emitPresence: (sample) => fanOut(presence, sample),
    emitTray: (command) => fanOut(tray, command),
    emitClose: () => fanOut(closeRequested, null),
    calls,
  };
  Object.defineProperty(win, "__camerinTest", { value: hook, configurable: true });

  const loaded: ConnectionConfig | null = endpoint === null ? null : { mode: "remote", url: endpoint.baseUrl, token: endpoint.token };

  return {
    kind: "web",
    capabilities: () => CAPABILITIES,
    loadConnection: async () => ({ ok: true, value: loaded }),
    saveConnection: async () => ({ ok: true, value: true }),
    relayEndpoint: async () => ({ ok: true, value: endpoint }),
    fetch: (input, init) => win.fetch(input, init),
    openSocket: (url, protocols, handlers) =>
      new Promise((resolve) => {
        const socket = new WebSocket(url, [...protocols]);
        const handle: PlatformSocket = { send: (text) => socket.send(text), close: () => socket.close() };
        socket.addEventListener("open", () => {
          resolve({ ok: true, value: handle });
          handlers.onOpen();
        });
        socket.addEventListener("message", (event) => (typeof event.data === "string" ? handlers.onMessage(event.data) : undefined));
        socket.addEventListener("close", () => {
          resolve({ ok: false, code: "relay-unreachable" });
          handlers.onClose();
        });
      }),
    onPresenceSample: (listener) => void presence.push(listener),
    onTrayCommand: (listener) => void tray.push(listener),
    onCloseRequested: (listener) => void closeRequested.push(() => listener()),
    onSecondInstance: () => undefined,
    showWindow: async (focus) => void calls.showWindow.push({ focus }),
    hideWindow: async () => void calls.hideWindow.push(null),
    setTrayTitle: async (title) => void calls.setTrayTitle.push(title),
    notify: async (notice) => void calls.notify.push(notice),
    openExternal: async (url) => {
      const https = isHttpsUrl(url);
      const recorded = https ? calls.openExternal.push(url) : 0;
      return recorded > 0 ? { ok: true, value: true } : { ok: false, code: "open-failed" };
    },
    openOrcaApp: async () => ({ ok: false, code: "orca-app-missing" }),
    openModelsFolder: async () => ({ ok: false, code: "model-folder-failed" }),
    copyText: async (text) =>
      win.navigator.clipboard.writeText(text).then(
        () => true,
        () => false,
      ),
    quit: async () => undefined,
  };
};
