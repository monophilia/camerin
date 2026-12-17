import { Channel, type InvokeArgs, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { fetch as httpFetch } from "@tauri-apps/plugin-http";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { openUrl } from "@tauri-apps/plugin-opener";
import WebSocket from "@tauri-apps/plugin-websocket";
import { CONNECTION_FAILURES, CONNECTION_MODES } from "../../contract/types";
import type {
  ConnectionConfig,
  ConnectionFailure,
  ConnectionMode,
  PlatformCapabilities,
  PlatformKind,
  PlatformPort,
  PlatformSocket,
  PlatformSocketHandlers,
  PresenceSample,
  RelayEndpoint,
  RelayFailure,
  Result,
  TrayCommand,
} from "../../contract/types";
import { type Guard, isBoolean, isFiniteNumber, isText, literal, nullable, oneOf, shape } from "../../shared/guards/primitives";
import { isHttpsUrl } from "../../shared/https-url";

type Called<T> = Result<T, string>;

const NATIVE_KINDS = ["desktop", "mobile"] as const;

const isConnectionConfig = shape<ConnectionConfig>({ mode: oneOf(CONNECTION_MODES), url: isText, token: isText });
const isRelayEndpoint = shape<RelayEndpoint>({ baseUrl: isText, token: isText });
const isPresenceSample = shape<PresenceSample>({ idleSeconds: isFiniteNumber, locked: isBoolean, onBattery: isBoolean });
const isPlatformInfo = shape<{ readonly kind: (typeof NATIVE_KINDS)[number] }>({ kind: oneOf(NATIVE_KINDS) });
const isConnectionFailure = oneOf(CONNECTION_FAILURES);
const isShownTrayCommand: Guard<Exclude<TrayCommand, "quit">> = oneOf(["open", "close"] as const);
const isNull = (value: unknown): value is null => value === null;
const isNullableConfig = nullable(isConnectionConfig);
const isNullableEndpoint = nullable(isRelayEndpoint);
const isTextFrame = shape<{ readonly type: "Text"; readonly data: string }>({ type: literal("Text"), data: isText });
const isIgnoredFrame = shape<{ readonly type: "Binary" | "Ping" | "Pong" }>({ type: oneOf(["Binary", "Ping", "Pong"]) });

const DESKTOP_CAPABILITIES: PlatformCapabilities = {
  presence: true,
  tray: true,
  localRelay: true,
  openModelsFolder: false,
  openOrcaApp: true,
  windowControl: true,
};

const MOBILE_CAPABILITIES: PlatformCapabilities = {
  presence: false,
  tray: false,
  localRelay: false,
  openModelsFolder: false,
  openOrcaApp: false,
  windowControl: false,
};

const call = <T>(cmd: string, guard: Guard<T>, args?: InvokeArgs): Promise<Called<T>> =>
  invoke(cmd, args).then(
    (value): Called<T> => (guard(value) ? { ok: true, value } : { ok: false, code: "invalid-response" }),
    (reason): Called<T> => ({ ok: false, code: isText(reason) ? reason : "rejected" }),
  );

const connectionCall = async <T>(cmd: string, guard: Guard<T>, args?: InvokeArgs): Promise<Result<T, ConnectionFailure>> => {
  const result = await call(cmd, guard, args);
  return result.ok ? result : { ok: false, code: isConnectionFailure(result.code) ? result.code : "connection-io" };
};

const listenTo = <T>(event: string, guard: Guard<T>, listener: (payload: T) => void): void => {
  void listen(event, (message) => (guard(message.payload) ? listener(message.payload) : undefined)).catch(() => undefined);
};

const openPluginSocket = async (
  url: string,
  protocols: readonly string[],
  handlers: PlatformSocketHandlers,
): Promise<Result<PlatformSocket, RelayFailure>> => {
  const closedRef = { current: false };
  const releasedRef = { current: false };
  const pending: (() => void)[] = [];
  const notifyClosed = (): void => {
    const first = !closedRef.current;
    closedRef.current = true;
    return first ? handlers.onClose() : undefined;
  };
  // 届いた時にすぐ渡さないのは、呼び出し側がソケットを持つのは openSocket が返った後で、先に渡した hello に応えて送れないため
  const deliver = (task: () => void): void => (releasedRef.current ? task() : void pending.push(task));
  const release = (): void => {
    releasedRef.current = true;
    for (const task of pending.splice(0)) {
      task();
    }
  };
  // WebSocket.connect を使わないのは、connect の invoke が返ってから listener を足すので、それより先に届いたメッセージが消えるため
  const onMessage = new Channel((message) =>
    deliver(() => (isTextFrame(message) ? handlers.onMessage(message.data) : isIgnoredFrame(message) ? undefined : notifyClosed())),
  );
  const headers = Array.from(new Headers({ "Sec-WebSocket-Protocol": protocols.join(", ") }).entries());
  const connected = await call("plugin:websocket|connect", isFiniteNumber, { url, onMessage, config: { headers } });
  if (!connected.ok) return { ok: false, code: "relay-unreachable" };
  const socket = new WebSocket(connected.value, new Set());
  handlers.onOpen();
  setTimeout(release, 0);
  return {
    ok: true,
    value: {
      send: (text) => void socket.send(text).catch(notifyClosed),
      close: () => void socket.disconnect().then(notifyClosed, notifyClosed),
    },
  };
};

export const createTauriPlatform = async (): Promise<PlatformPort> => {
  const info = await call("platform_info", isPlatformInfo);
  const kind: PlatformKind = info.ok ? info.value.kind : "mobile";
  const modeRef: { current: ConnectionMode | null } = { current: null };

  const refreshMode = async (): Promise<void> => {
    const loaded = kind === "desktop" ? await connectionCall("load_connection", isNullableConfig) : null;
    modeRef.current = loaded !== null && loaded.ok && loaded.value !== null ? loaded.value.mode : null;
  };
  await refreshMode();

  const capabilities = (): PlatformCapabilities =>
    kind === "desktop" ? { ...DESKTOP_CAPABILITIES, openModelsFolder: modeRef.current === "local" } : MOBILE_CAPABILITIES;

  const invokeIf = (allowed: boolean, cmd: string, args?: InvokeArgs): Promise<void> =>
    allowed ? call(cmd, isNull, args).then(() => undefined) : Promise.resolve();

  return {
    kind,
    capabilities,
    loadConnection: () => connectionCall("load_connection", isNullableConfig),
    saveConnection: async (config) => {
      const saved = await connectionCall("save_connection", isNull, { config });
      await (saved.ok ? refreshMode() : Promise.resolve());
      return saved.ok ? { ok: true, value: true } : saved;
    },
    relayEndpoint: () => connectionCall("relay_endpoint", isNullableEndpoint),
    fetch: (input, init) => httpFetch(input, init),
    openSocket: openPluginSocket,
    onPresenceSample: (listener) => listenTo("presence-sample", isPresenceSample, listener),
    onTrayCommand: (listener) => listenTo("tray-command", isShownTrayCommand, listener),
    onCloseRequested: (listener) => listenTo("close-requested", isNull, () => listener()),
    onSecondInstance: (listener) => listenTo("second-instance", isNull, () => listener()),
    showWindow: (focus) => invokeIf(capabilities().windowControl, "show_window", { focus }),
    hideWindow: () => invokeIf(capabilities().windowControl, "hide_window"),
    setTrayTitle: (title) => invokeIf(capabilities().tray, "set_tray_title", { title }),
    notify: async (notice) => {
      const granted = (await isPermissionGranted()) || (await requestPermission()) === "granted";
      return granted ? sendNotification(notice.body === null ? { title: notice.title } : { title: notice.title, body: notice.body }) : undefined;
    },
    openExternal: async (url) => {
      const https = isHttpsUrl(url);
      return https
        ? openUrl(url).then(
            () => ({ ok: true, value: true }),
            () => ({ ok: false, code: "open-failed" }),
          )
        : { ok: false, code: "open-failed" };
    },
    openOrcaApp: async (appPath) => {
      const result = capabilities().openOrcaApp ? await call("open_orca_app", isNull, { path: appPath }) : null;
      return result !== null && result.ok ? { ok: true, value: true } : { ok: false, code: "orca-app-missing" };
    },
    openModelsFolder: async () => {
      const result = capabilities().openModelsFolder ? await call("open_models_folder", isNull) : null;
      return result !== null && result.ok ? { ok: true, value: true } : { ok: false, code: "model-folder-failed" };
    },
    copyText: (text) =>
      navigator.clipboard.writeText(text).then(
        () => true,
        () => false,
      ),
    quit: () => call("quit_app", isNull).then(() => undefined),
  };
};
