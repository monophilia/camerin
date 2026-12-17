import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MODEL,
  EMPTY_ORCA,
  EMPTY_STORE,
  FIXED_LINES,
  IRODORI_MODEL,
  LAUNCHER_ITEMS,
  ORCA_ONLY_UI,
  PREFECTURES,
  PRESENCE_TIMING,
  STAGE_STATE,
  UI_ATTRIBUTE,
  UI_MARKS,
  UI_MESSAGES,
  WEATHER,
} from "../../../src/contract/types";
import type {
  AttentionNotice,
  AudioPort,
  ConnectionConfig,
  ConnectionFailure,
  Expression,
  FeedFailure,
  FramingPreference,
  McpInfo,
  ModelCatalog,
  ModelEntry,
  ModelRef,
  NewsItem,
  OrcaAnswerRequest,
  OrcaChat,
  OrcaData,
  OrcaFailure,
  OrcaItem,
  OrcaLinkState,
  OrcaNotice,
  OrcaQuestion,
  OrcaSendChatRequest,
  OrcaSendFailure,
  OrcaSendTodoRequest,
  PanelId,
  PlaceCandidate,
  PlatformCapabilities,
  PlatformPort,
  PostalFailure,
  PostalLookupRequest,
  PresenceMode,
  PresenceNotice,
  PresenceSample,
  RelayConnectionState,
  RelayFailure,
  RenderLoad,
  Result,
  RoomApi,
  SpeechPayload,
  SpeechTrigger,
  StageBootFailure,
  StageFrame,
  StageHandles,
  StageModelSource,
  StoreData,
  StoreFailure,
  StoreMutation,
  TodoItem,
  TrayCommand,
  TtsInstallStatus,
  WeatherView,
} from "../../../src/contract/types";
import * as characterRuntime from "../../../src/renderer/app/character-runtime";
import { bootRenderer } from "../../../src/renderer/app/main";
import { CHAT_SENDING_ATTRIBUTE } from "../../../src/renderer/hud/chat-send";
import { APP_DISPLAY_NAME } from "../../../src/shared/app-identity";
import { createRng } from "../../../src/shared/rng";

const AT = "2026-12-15T09:00:00.000Z";
const NOW = new Date(2026, 11, 15, 9, 0);
const LINE_MS = 1000;
const STEP_MS = 100;
const TELL_MS = 5000;

const AUTO: PresenceNotice = { mode: "auto", intent: "autonomous", onBattery: false };
const MANUAL: PresenceNotice = { mode: "manual", intent: "attentive", onBattery: false };
const HIDDEN: PresenceNotice = { mode: "hidden", intent: "attentive", onBattery: false };

const DEFAULT_BACKGROUND_URL = "/assets/background/room_bg.jpg";
const MINI_REF: ModelRef = { source: "user", id: "mini-costume" };
const BROKEN_REF: ModelRef = { source: "user", id: "broken-clip-cycle" };

const DEFAULT_ENTRY: ModelEntry = {
  ref: DEFAULT_MODEL,
  displayName: "Violet Gothic",
  state: "ready",
  problem: null,
  rootUrl: "/assets/models/builtin/violet-gothic/",
  backgroundUrl: DEFAULT_BACKGROUND_URL,
};

const MINI_ENTRY: ModelEntry = {
  ref: MINI_REF,
  displayName: "Mini Costume",
  state: "ready",
  problem: null,
  rootUrl: "/assets/models/user/mini-costume/",
  backgroundUrl: "/assets/models/user/mini-costume/room_bg.jpg",
};

const BROKEN_ENTRY: ModelEntry = {
  ref: BROKEN_REF,
  displayName: "Broken Clip Cycle",
  state: "invalid",
  problem: "clip-chain",
  rootUrl: "/assets/models/user/broken-clip-cycle/",
  backgroundUrl: DEFAULT_BACKGROUND_URL,
};

const MODEL_CATALOG: ModelCatalog = { entries: [DEFAULT_ENTRY, MINI_ENTRY, BROKEN_ENTRY], userDir: "/data/models" };

const modelKeyOf = (ref: ModelRef): string => `${ref.source}:${ref.id}`;

const TTS_ABSENT: TtsInstallStatus = { phase: "absent", receivedBytes: 0, totalBytes: 0, failure: null, installedPaths: null };
const TTS_READY: TtsInstallStatus = {
  phase: "ready",
  receivedBytes: 0,
  totalBytes: 0,
  failure: null,
  installedPaths: { executable: "/data/tts/runtime/speech", modelPath: "/data/tts/models/model.gguf" },
};
type SendReply = Result<true, OrcaSendFailure | StoreFailure | RelayFailure>;

const SENT: SendReply = { ok: true, value: true };
const SEND_FAILED: SendReply = { ok: false, code: "orca-send-failed" };

const replyRef = (reply: SendReply): { current: SendReply } => ({ current: reply });

const WEATHER_VIEW: WeatherView = {
  city: "東京",
  condition: "晴れ",
  icon: "clear",
  tempC: 12,
  humidityPct: 40,
  hourly: [],
  fetchedAt: NOW.toISOString(),
};

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>テスト新聞</title><item><title>見出し</title><link>https://example.com/a</link><pubDate>Tue, 15 Dec 2026 09:00:00 GMT</pubDate></item></channel></rss>`;

const orcaMarks: readonly string[] = ORCA_ONLY_UI;

const selectorOf = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

const marks = (): readonly string[] =>
  Array.from(document.querySelectorAll(`[${UI_ATTRIBUTE}]`), (element) => element.getAttribute(UI_ATTRIBUTE) ?? "");

const countOf = (mark: string): number => document.querySelectorAll(selectorOf(mark)).length;

const text = (mark: string): string | null => document.querySelector(selectorOf(mark))?.textContent ?? null;

const click = (mark: string): void => {
  document.querySelector<HTMLElement>(selectorOf(mark))?.click();
};

const expanded = (mark: string): boolean => document.querySelector(selectorOf(mark))?.getAttribute("aria-expanded") === "true";

const widgetCity = (): string | null => document.querySelector(`${selectorOf(UI_MARKS.weatherWidget)} .weather-city`)?.textContent ?? null;

const badgeText = (): string | null =>
  document.querySelector(`${selectorOf(UI_MARKS.launcherHandle)} ${selectorOf(UI_MARKS.badge)}`)?.textContent ?? null;

const field = (name: string): HTMLInputElement | null => document.querySelector<HTMLInputElement>(`[name="${name}"]`);

const mark = <T extends HTMLElement = HTMLElement>(name: string): T | null => document.querySelector<T>(selectorOf(name));

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const fill = (target: Control | null, value: string, event: "input" | "change" = "input"): void => {
  if (target === null) return;
  target.value = value;
  target.dispatchEvent(new Event(event, { bubbles: true }));
};

const openedTitle = (): string | null => mark(UI_MARKS.panel)?.getAttribute("aria-label") ?? null;

const watchBubble = (): { readonly shown: () => readonly string[] } => {
  const element = mark(UI_MARKS.bubble);
  const seen: string[] = [];
  const observer = new MutationObserver(() => {
    seen.push(element?.textContent ?? "");
  });
  if (element !== null) observer.observe(element, { childList: true, characterData: true, subtree: true });
  return { shown: () => seen };
};

const APP_MESSAGES: readonly string[] = Object.values(UI_MESSAGES);

const announcedIn = (texts: readonly string[]): readonly string[] =>
  texts.filter((shown, index) => shown !== texts[index - 1] && APP_MESSAGES.includes(shown));

const answerQuestionCard = (): void => {
  document.querySelector<HTMLElement>(`${selectorOf("question-card")} [name="option"]`)?.click();
  document.querySelector<HTMLElement>(`${selectorOf("question-card")} [name="answer"]`)?.click();
};

const settingsUpdates = (mutations: readonly StoreMutation[]): readonly StoreMutation[] =>
  mutations.filter((mutation) => mutation.op === "settings.update");

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const flush = (): Promise<void> => sleep(0);

const item = (number: number, title: string): OrcaItem => ({
  number,
  title,
  description: "",
  doneMeans: "",
  status: "needs-you",
  chatId: null,
  updatedAt: AT,
});

const question = (id: string, itemNumber: number | null): OrcaQuestion => ({
  id,
  itemNumber,
  text: "どれにしますか",
  options: [
    { label: "案A", detail: null },
    { label: "案B", detail: null },
  ],
  recommended: null,
  multi: false,
  allowFreeText: false,
  askedAt: AT,
  answered: false,
});

const notice = (id: string, read: boolean): OrcaNotice => ({ id, kind: "info", title: id, body: null, itemNumber: null, createdAt: AT, read });

const chat = (id: string, isHome: boolean): OrcaChat => ({ id, title: `チャット${id}`, state: "active", isHome, summary: null, lastActivityAt: AT });

const todoItem = (id: string, title: string): TodoItem => ({ id, title, memo: "", done: false, createdAt: AT, sentAt: null });

const storeWith = (orca: Partial<OrcaData>, patch: Partial<StoreData> = {}): StoreData => ({
  ...EMPTY_STORE,
  ...patch,
  orca: { ...EMPTY_ORCA, ...orca },
});

const ORCA_STORE = storeWith({
  items: [item(1, "実装")],
  questions: [question("q1", 1)],
  tasks: [{ id: "t1", title: "ビルド", state: "running", itemNumber: null, agent: null, updatedAt: AT }],
  chats: [chat("c1", true)],
});

const withFraming = (store: StoreData, framing: FramingPreference): StoreData => ({
  ...store,
  settings: { ...store.settings, display: { ...store.settings.display, framing } },
});

const withModel = (store: StoreData, model: ModelRef): StoreData => ({
  ...store,
  settings: { ...store.settings, display: { ...store.settings.display, model } },
});

const withCity = (store: StoreData, cityLabel: string): StoreData => ({
  ...store,
  settings: { ...store.settings, weather: { ...store.settings.weather, cityLabel } },
});

const createStudio = () => {
  type Playback = { readonly text: string; readonly startedMs: number; stoppedMs: number | null };
  const texts: string[] = [];
  const playbacks: Playback[] = [];
  const clock = { nowMs: 0 };
  const payloadOf = (line: string, expression: Expression = "neutral"): SpeechPayload => {
    texts.push(line);
    return {
      utteranceId: `u-${texts.length}`,
      text: line,
      expression,
      origin: "injected",
      wav: new Uint8Array([texts.length - 1]),
      timeline: null,
      voiceStatus: "audio",
    };
  };
  const audio: AudioPort = {
    start: async (wav) => {
      const playback: Playback = { text: texts[wav[0] ?? -1] ?? "", startedMs: clock.nowMs, stoppedMs: null };
      playbacks.push(playback);
      return {
        durationSec: LINE_MS / 1000,
        read: () => ({ rms: 0.1, lowEnergy: 0, highEnergy: 0 }),
        stop: () => {
          playback.stoppedMs = clock.nowMs;
        },
      };
    },
  };
  return {
    audio,
    payloadOf,
    clock,
    audioStops: (): number => playbacks.filter((playback) => playback.stoppedMs !== null).length,
    startedTexts: (): readonly string[] => playbacks.map((playback) => playback.text),
    playedTexts: (): readonly string[] =>
      playbacks.map((playback) =>
        playback.stoppedMs !== null && playback.stoppedMs - playback.startedMs < LINE_MS ? `${playback.text}（中断）` : playback.text,
      ),
    finishedTexts: (): readonly string[] =>
      playbacks
        .filter((playback) => playback.stoppedMs !== null && playback.stoppedMs - playback.startedMs >= LINE_MS)
        .map((playback) => playback.text),
  };
};

const createStage = () => {
  const visibleCalls: boolean[] = [];
  const batteryCalls: boolean[] = [];
  const framings: FramingPreference[] = [];
  const insets: number[] = [];
  const modelLoads: StageModelSource[] = [];
  const pointers: (readonly [number, number])[] = [];
  const hit = { current: true };
  const frameRef: { current: ((dtMs: number) => StageFrame) | null } = { current: null };
  const handles: StageHandles = {
    rig: {
      setMouth: () => undefined,
      setExpression: () => undefined,
      setBlink: () => undefined,
      setPointer: (x, y) => {
        pointers.push([x, y]);
      },
    },
    isCharacterHit: () => hit.current,
    setVisible: (visible) => {
      visibleCalls.push(visible);
    },
    setOnBattery: (onBattery) => {
      batteryCalls.push(onBattery);
    },
    setFraming: (preference) => {
      framings.push(preference);
    },
    setBottomInset: (px) => {
      insets.push(px);
    },
    run: (frame) => {
      frameRef.current = frame;
    },
    loadModel: async (source) => {
      modelLoads.push(source);
      return { ok: true, value: true };
    },
  };
  return { handles, visibleCalls, batteryCalls, framings, insets, modelLoads, pointers, hit, frameRef };
};

const createTimers = () => {
  type Timer = { readonly at: number; readonly run: () => void };
  const pending = new Map<number, Timer>();
  const clock = { nowMs: 0, nextHandle: 1 };
  const earliest = (limitMs: number) =>
    [...pending.entries()].filter(([, timer]) => timer.at <= limitMs).sort(([, a], [, b]) => a.at - b.at)[0];
  return {
    port: {
      set: (callback: () => void, ms: number): number => {
        const handle = clock.nextHandle;
        clock.nextHandle += 1;
        pending.set(handle, { at: clock.nowMs + ms, run: callback });
        return handle;
      },
      clear: (handle: number): void => {
        pending.delete(handle);
      },
    },
    size: (): number => pending.size,
    advance: async (ms: number): Promise<void> => {
      const limitMs = clock.nowMs + ms;
      for (let due = earliest(limitMs); due !== undefined; due = earliest(limitMs)) {
        pending.delete(due[0]);
        clock.nowMs = Math.max(clock.nowMs, due[1].at);
        due[1].run();
        await flush();
      }
      clock.nowMs = limitMs;
    },
  };
};

const DESKTOP_CAPABILITIES: PlatformCapabilities = {
  presence: true,
  tray: true,
  localRelay: true,
  openModelsFolder: true,
  openOrcaApp: true,
  windowControl: true,
};

type ConnectionRead = Result<ConnectionConfig | null, ConnectionFailure>;

const LOCAL_CONNECTION: ConnectionConfig = { mode: "local", url: "", token: "" };

const createPlatformFake = (patch: Partial<PlatformCapabilities>, savedConnection: ConnectionRead) => {
  const capabilities: PlatformCapabilities = { ...DESKTOP_CAPABILITIES, ...patch };
  const connection: {
    readonly read: { current: ConnectionRead };
    readonly saveReply: { current: Result<true, ConnectionFailure> };
    readonly saves: ConnectionConfig[];
  } = { read: { current: savedConnection }, saveReply: { current: { ok: true, value: true } }, saves: [] };
  const savedMode = (): ConnectionConfig["mode"] | null => (connection.read.current.ok ? (connection.read.current.value?.mode ?? null) : null);
  const listeners = {
    sample: [] as ((sample: PresenceSample) => void)[],
    tray: [] as ((command: TrayCommand) => void)[],
    close: [] as (() => void)[],
    second: [] as (() => void)[],
  };
  const calls = {
    shown: [] as boolean[],
    hidden: 0,
    trayTitles: [] as string[],
    notified: [] as AttentionNotice[],
    orcaOpened: [] as string[],
    copied: [] as string[],
  };
  const orcaOpenReply: { current: Result<true, OrcaFailure> } = { current: { ok: true, value: true } };
  const platform: PlatformPort = {
    kind: "desktop",
    capabilities: () => ({ ...capabilities, openModelsFolder: capabilities.openModelsFolder && savedMode() === "local" }),
    loadConnection: async () => connection.read.current,
    saveConnection: async (config) => {
      connection.saves.push(config);
      const reply = connection.saveReply.current;
      if (reply.ok) connection.read.current = { ok: true, value: config };
      return reply;
    },
    relayEndpoint: async () => ({ ok: true, value: null }),
    fetch: async () => new Response(null, { status: 404 }),
    openSocket: async () => ({ ok: false, code: "relay-unreachable" }),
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
      calls.shown.push(focus);
    },
    hideWindow: async () => {
      calls.hidden += 1;
    },
    setTrayTitle: async (title) => {
      calls.trayTitles.push(title);
    },
    notify: async (notice) => {
      calls.notified.push(notice);
    },
    openExternal: async () => ({ ok: false, code: "open-failed" }),
    openOrcaApp: async (appPath) => {
      calls.orcaOpened.push(appPath);
      return orcaOpenReply.current;
    },
    openModelsFolder: async () => ({ ok: true, value: true }),
    copyText: async (text) => {
      calls.copied.push(text);
      return true;
    },
    quit: async () => undefined,
  };
  const expected: { current: PresenceMode } = { current: "hidden" };
  const sample = (onBattery: boolean): void => {
    for (const listener of listeners.sample) listener({ idleSeconds: PRESENCE_TIMING.idleThresholdSec, locked: false, onBattery });
  };
  const tray = (command: TrayCommand): void => {
    for (const listener of listeners.tray) listener(command);
  };
  const drivePresence = (target: PresenceNotice): void => {
    const from = expected.current;
    expected.current = target.mode;
    switch (target.mode) {
      case "manual":
        tray("open");
        if (target.intent === "autonomous") sample(target.onBattery);
        return;
      case "auto":
        if (from === "manual") tray("close");
        sample(target.onBattery);
        return;
      case "hidden":
        tray("close");
        return;
    }
  };
  return { platform, calls, orcaOpenReply, drivePresence, connection };
};

type PlatformFake = ReturnType<typeof createPlatformFake>;

const ASSET_PATHS = new WeakMap<Blob, string>();

const objectUrls = { byUrl: new Map<string, string>(), created: [] as string[], revoked: [] as string[] };

const assetOf = (url: string | null): string | null => (url === null ? null : (objectUrls.byUrl.get(url) ?? null));

beforeEach(() => {
  objectUrls.byUrl.clear();
  objectUrls.created.length = 0;
  objectUrls.revoked.length = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation((object) => {
    const url = `blob:asset-${objectUrls.created.length + 1}`;
    objectUrls.created.push(url);
    objectUrls.byUrl.set(url, object instanceof Blob ? (ASSET_PATHS.get(object) ?? "") : "");
    return url;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
    objectUrls.revoked.push(url);
  });
});

type ApiGates = {
  readonly snapshotGate?: Promise<void>;
  readonly snapshotFails?: boolean;
  readonly weatherGate?: Promise<void>;
  readonly models?: () => Promise<Result<ModelCatalog, RelayFailure>>;
  readonly clientReadyFails?: boolean;
};

const createApi = (
  studio: ReturnType<typeof createStudio>,
  initial: { store: StoreData; link: OrcaLinkState; ttsInstall: TtsInstallStatus; connection: RelayConnectionState },
  gating: ApiGates,
  drivePresence: PlatformFake["drivePresence"],
) => {
  const requests: SpeechTrigger[] = [];
  const mutations: StoreMutation[] = [];
  const calls = { mcpInfo: 0, clientReady: 0, modelList: 0, newsRaw: 0 };
  const assets: string[] = [];
  const sentPresence: PresenceMode[] = [];
  const connection = { current: initial.connection };
  const orca = {
    chats: [] as OrcaSendChatRequest[],
    answers: [] as OrcaAnswerRequest[],
    todos: [] as OrcaSendTodoRequest[],
    watching: [] as (string | null)[],
    chatReply: replyRef(SENT),
    answerReply: replyRef(SENT),
    todoReply: replyRef(SENT),
  };
  const postal: {
    readonly lookups: PostalLookupRequest[];
    readonly reply: { current: Result<readonly PlaceCandidate[], PostalFailure | RelayFailure> };
    readonly broken: { current: boolean };
  } = { lookups: [], reply: { current: { ok: false, code: "postal-not-found" } }, broken: { current: false } };
  const tts = {
    status: { current: initial.ttsInstall },
    subscriptions: 0,
    listeners: [] as ((status: TtsInstallStatus) => void)[],
    starts: 0,
    cancels: 0,
    removes: 0,
  };
  const weather: { readonly calls: boolean[]; reply: Result<WeatherView, FeedFailure> } = {
    calls: [],
    reply: { ok: true, value: WEATHER_VIEW },
  };
  const gates = new Map<string, Promise<void>>();
  const readyLink = { current: initial.link };
  const latest = { current: initial.store };
  const mutateReply: { current: (mutation: StoreMutation) => Result<StoreData, StoreFailure | RelayFailure> } = {
    current: () => ({ ok: true, value: latest.current }),
  };
  const speechReply: { current: ((trigger: SpeechTrigger) => Promise<Result<SpeechPayload, RelayFailure>>) | null } = { current: null };
  const mcp: { current: McpInfo } = { current: { state: "disabled", url: "http://127.0.0.1:47821/mcp", token: "token-0" } };
  const listeners = {
    link: [] as ((state: OrcaLinkState) => void)[],
    store: [] as ((store: StoreData) => void)[],
    push: [] as ((payload: SpeechPayload) => void)[],
    connection: [] as ((state: RelayConnectionState) => void)[],
    attention: [] as ((notice: AttentionNotice) => void)[],
  };
  const lineOf = (trigger: SpeechTrigger): { readonly text: string; readonly expression: Expression } => {
    switch (trigger.kind) {
      case "greeting":
        return FIXED_LINES["greet-morning"];
      case "tap":
        return FIXED_LINES["tap-1"];
      case "weather-open":
        return { text: "open-weather", expression: "neutral" };
      case "news-reaction":
        return { text: `news-${trigger.newsId}`, expression: "neutral" };
      default:
        return { text: trigger.kind, expression: "neutral" };
    }
  };
  const api: RoomApi = {
    storeSnapshot: async () => {
      await gating.snapshotGate;
      return gating.snapshotFails === true ? { ok: false, code: "relay-unreachable" } : { ok: true, value: initial.store };
    },
    storeMutate: async (mutation) => {
      mutations.push(mutation);
      const reply = mutateReply.current(mutation);
      if (reply.ok) latest.current = reply.value;
      return reply;
    },
    speechRequest: async (trigger) => {
      requests.push(trigger);
      await gates.get(trigger.kind);
      const replaced = speechReply.current;
      if (replaced !== null) return replaced(trigger);
      const line = lineOf(trigger);
      return { ok: true, value: studio.payloadOf(line.text, line.expression) };
    },
    weatherGet: async (refresh) => {
      weather.calls.push(refresh);
      await gating.weatherGate;
      return weather.reply;
    },
    newsRaw: async () => {
      calls.newsRaw += 1;
      await gates.get("news-raw");
      return { ok: true, value: [{ url: "https://example.com/feed", xml: RSS }] };
    },
    mcpInfo: async () => {
      calls.mcpInfo += 1;
      const value = mcp.current;
      await gates.get("mcp-info");
      return { ok: true, value };
    },
    mcpRegenerateToken: async () => {
      const value = mcp.current;
      await gates.get("mcp-regenerate");
      return { ok: true, value };
    },
    clientReady: async () => {
      calls.clientReady += 1;
      const link = readyLink.current;
      await gates.get("client-ready");
      return gating.clientReadyFails === true ? { ok: false, code: "relay-unreachable" } : { ok: true, value: { link } };
    },
    orcaSendChat: async (request) => {
      orca.chats.push(request);
      await gates.get("orca-send-chat");
      return orca.chatReply.current;
    },
    orcaAnswer: async (request) => {
      orca.answers.push(request);
      await gates.get("orca-answer");
      return orca.answerReply.current;
    },
    orcaSendTodo: async (request) => {
      orca.todos.push(request);
      await gates.get("orca-send-todo");
      return orca.todoReply.current;
    },
    placeLookupPostal: async (request) => {
      postal.lookups.push(request);
      await gates.get("place-lookup-postal");
      if (postal.broken.current) throw new Error("ipc down");
      return postal.reply.current;
    },
    ttsInstallStatus: async () => ({ ok: true, value: tts.status.current }),
    ttsInstallStart: async () => {
      tts.starts += 1;
      return { ok: true, value: true };
    },
    ttsInstallCancel: async () => {
      tts.cancels += 1;
      return { ok: true, value: true };
    },
    ttsInstallRemove: async () => {
      tts.removes += 1;
      return { ok: true, value: true };
    },
    modelList: () => {
      calls.modelList += 1;
      return (gating.models ?? (async () => ({ ok: true, value: MODEL_CATALOG }) as const))();
    },
    fetchAsset: async (path) => {
      assets.push(path);
      const blob = new Blob([path], { type: "application/octet-stream" });
      ASSET_PATHS.set(blob, path);
      return { ok: true, value: blob };
    },
    sendPresence: (mode) => {
      sentPresence.push(mode);
    },
    sendWatch: (chatId) => {
      orca.watching.push(chatId);
    },
    onConnectionChanged: (listener) => {
      listeners.connection.push(listener);
      listener(connection.current);
    },
    onTtsInstallChanged: (listener) => {
      tts.subscriptions += 1;
      tts.listeners.push(listener);
      return () => {
        tts.listeners = tts.listeners.filter((registered) => registered !== listener);
      };
    },
    onLinkChanged: (listener) => {
      listeners.link.push(listener);
    },
    onStoreChanged: (listener) => {
      listeners.store.push(listener);
    },
    onSpeechPush: (listener) => {
      listeners.push.push(listener);
    },
    onAttention: (listener) => {
      listeners.attention.push(listener);
    },
  };
  const emit = {
    link: (state: OrcaLinkState): void => {
      for (const listener of listeners.link) listener(state);
    },
    presence: drivePresence,
    connection: (state: RelayConnectionState): void => {
      connection.current = state;
      for (const listener of listeners.connection) listener(state);
    },
    store: (store: StoreData): void => {
      for (const listener of listeners.store) listener(store);
    },
    push: (payload: SpeechPayload): void => {
      for (const listener of listeners.push) listener(payload);
    },
    tts: (status: TtsInstallStatus): void => {
      tts.status.current = status;
      for (const listener of tts.listeners) listener(status);
    },
  };
  return { api, requests, mutations, weather, calls, gates, readyLink, mutateReply, speechReply, mcp, emit, orca, postal, tts, assets, sentPresence };
};

type StageResult = Result<StageHandles, StageBootFailure>;

type BootOptions = ApiGates & {
  readonly store?: StoreData;
  readonly presence?: PresenceNotice;
  readonly link?: OrcaLinkState;
  readonly ttsInstall?: TtsInstallStatus;
  readonly connection?: RelayConnectionState;
  readonly savedConnection?: ConnectionRead;
  readonly capabilities?: Partial<PlatformCapabilities>;
  readonly stage?: StageResult;
  readonly stageGate?: Promise<void>;
  readonly failRoots?: readonly string[];
  readonly bootStage?: (source: StageModelSource) => Promise<StageResult>;
};

const launch = (options: BootOptions = {}) => {
  const studio = createStudio();
  const stage = createStage();
  const platform = createPlatformFake(options.capabilities ?? {}, options.savedConnection ?? { ok: true, value: LOCAL_CONNECTION });
  const api = createApi(
    studio,
    {
      store: options.store ?? EMPTY_STORE,
      link: options.link ?? "disconnected",
      ttsInstall: options.ttsInstall ?? TTS_ABSENT,
      connection: options.connection ?? "open",
    },
    options,
    platform.drivePresence,
  );
  const timers = createTimers();
  const canvas = document.createElement("canvas");
  canvas.setAttribute(UI_ATTRIBUTE, UI_MARKS.canvas);
  const background = document.createElement("img");
  background.setAttribute(UI_ATTRIBUTE, UI_MARKS.roomBackground);
  const hudRoot = document.createElement("div");
  document.body.replaceChildren(background, canvas, hudRoot);
  const bootCalls: string[] = [];
  const decide =
    options.bootStage ??
    (async (source: StageModelSource): Promise<StageResult> => {
      await options.stageGate;
      if (options.failRoots?.includes(source.rootUrl) === true) return { ok: false, code: "asset-load-failed" };
      return options.stage ?? { ok: true, value: stage.handles };
    });
  const bootStage = async (source: StageModelSource): Promise<StageResult> => {
    bootCalls.push(source.rootUrl);
    const result = await decide(source);
    if (result.ok) canvas.setAttribute(STAGE_STATE.attribute, STAGE_STATE.ready);
    return result;
  };
  const reconnects = { count: 0 };
  const booted = bootRenderer({
    api: api.api,
    platform: platform.platform,
    reconnect: async () => {
      reconnects.count += 1;
      api.emit.connection("connecting");
    },
    canvas,
    hudRoot,
    audio: studio.audio,
    rng: createRng(7),
    clock: () => NOW,
    timers: timers.port,
    bootStage,
    setBackground: (url) => background.setAttribute("src", url),
  });
  platform.drivePresence(options.presence ?? AUTO);
  return { studio, stage, api, platform, timers, canvas, hudRoot, background, bootCalls, booted, reconnects };
};

const driverOf = (harness: ReturnType<typeof launch>) => {
  const loads: RenderLoad[] = [];
  const advance = async (ms: number): Promise<void> => {
    for (const _ of Array.from({ length: Math.ceil(ms / STEP_MS) })) {
      harness.studio.clock.nowMs += STEP_MS;
      const frame = harness.stage.frameRef.current?.(STEP_MS);
      if (frame !== undefined) loads.push(frame.load);
      await flush();
    }
  };
  const clickCanvas = (): void => {
    harness.canvas.dispatchEvent(new MouseEvent("click", { clientX: 40, clientY: 40, bubbles: true }));
  };
  return { advance, clickCanvas, loads };
};

const boot = async (options: BootOptions = {}) => {
  const harness = launch(options);
  const bubbles = watchBubble();
  await harness.booted;
  await flush();
  return { ...harness, ...driverOf(harness), bubbles };
};

const gate = (): { readonly promise: Promise<void>; readonly open: () => void } => {
  const opener: { current: () => void } = { current: () => undefined };
  const promise = new Promise<void>((resolve) => {
    opener.current = resolve;
  });
  return { promise, open: () => opener.current() };
};

describe("renderer の組み立て: 表示名", () => {
  it("起動すると、document.title が表示名になる", async () => {
    await boot();
    expect(document.title).toBe(APP_DISPLAY_NAME);
  });

  it("index.html の title 要素には、表示名の文字列を書かない", () => {
    const html = readFileSync(resolve(process.cwd(), "src/renderer/index.html"), "utf8");
    expect(/<title>([^<]*)<\/title>/.exec(html)?.[1]).toBe("");
  });
});

describe("renderer の組み立て: 起動の順序", () => {
  it("th-boot-order: 保存データを読み終えるまで、メニューのボタンは DOM に無く、読み終えてから出る", async () => {
    const snapshot = gate();
    const { booted } = launch({ snapshotGate: snapshot.promise });
    await flush();
    const handleBeforeSnapshot = countOf(UI_MARKS.launcherHandle);
    snapshot.open();
    await booted;
    expect([handleBeforeSnapshot, countOf(UI_MARKS.launcherHandle)]).toEqual([0, 1]);
  });

  it("th-boot-early-push: ステージの起動中に届いたセリフの push は、起動の後に再生される。接続の状態は clientReady の値になる", async () => {
    const stageReady = gate();
    const harness = launch({ store: ORCA_STORE, link: "connected", presence: AUTO, stageGate: stageReady.promise });
    await flush();
    harness.api.emit.push(harness.studio.payloadOf("通知です"));
    harness.api.emit.link("disconnected");
    stageReady.open();
    await harness.booted;
    await driverOf(harness).advance(TELL_MS);
    const orcaItems = marks().filter((mark) => ["launcher:tasks", "launcher:chat", "launcher:notices"].includes(mark)).length;
    expect({ bubble: text(UI_MARKS.bubble), orcaItems }).toEqual({ bubble: "通知です", orcaItems: 3 });
  });

  it.each<StageBootFailure>(["render-backend-unsupported", "asset-load-failed"])(
    "th-boot-stage-failed: ステージの起動が %s で失敗しても、吹き出しに失敗の文言を出し、描画先に failed を付け、メニューと天気は使える",
    async (code) => {
      const { canvas } = await boot({ stage: { ok: false, code } });
      expect({
        bubble: text(UI_MARKS.bubble),
        state: canvas.getAttribute(STAGE_STATE.attribute),
        handle: countOf(UI_MARKS.launcherHandle),
        widget: countOf(UI_MARKS.weatherWidget),
      }).toEqual({ bubble: UI_MESSAGES.sceneFailed, state: STAGE_STATE.failed, handle: 1, widget: 1 });
    },
  );
});

describe("renderer の組み立て: HUD", () => {
  it("ts-boot-orca-hidden: 未接続の間は、item や質問が保存データに在っても、Orca の UI の目印を持つ要素が 1 つも無い", async () => {
    await boot({ store: ORCA_STORE, link: "disconnected" });
    expect(marks()).toContain("launcher-handle");
    expect(marks().filter((mark) => orcaMarks.includes(mark))).toEqual([]);
  });

  it("ts-boot-orca-shown: 接続中になると、ランチャーの Orca の 3 項目・item スタック・質問のカードが出る", async () => {
    const { api } = await boot({ store: ORCA_STORE, link: "disconnected" });
    api.emit.link("connected");
    expect(
      ["launcher:tasks", "launcher:chat", "launcher:notices", "item-stack", "question-card"].filter(
        (mark) => !marks().includes(mark),
      ),
    ).toEqual([]);
  });

  it("th-boot-orca-disconnect: タスクのパネルを開いたまま未接続になると、パネルが閉じ、Orca の UI が消える", async () => {
    const { api } = await boot({ store: ORCA_STORE, link: "connected" });
    click("launcher:tasks");
    await flush();
    expect(marks()).toContain("panel");
    api.emit.link("disconnected");
    expect([marks().includes("panel"), marks().filter((mark) => orcaMarks.includes(mark))]).toEqual([false, []]);
  });

  it("ts-boot-badge: 未読の通知が 2 件になると、ランチャーのボタンのバッジが 2 になる", async () => {
    const { api } = await boot({ link: "connected" });
    api.emit.store(storeWith({ notices: [notice("n1", false), notice("n2", false), notice("n3", true)] }));
    expect(badgeText()).toBe("2");
  });

  it("ts-boot-answer: 質問のカードで回答すると orcaAnswer が main へ渡り、store の変更としては渡らない", async () => {
    const { api } = await boot({ store: ORCA_STORE, link: "connected" });
    answerQuestionCard();
    expect({ answers: api.orca.answers, mutations: api.mutations }).toEqual({
      answers: [{ questionId: "q1", selected: [0], freeText: null }],
      mutations: [],
    });
  });

  it("ts-boot-initial-manual: 起動の時の在席が既に manual の時も、挨拶のセリフを要求し、起動時の保存データが HUD に出る", async () => {
    const store: StoreData = {
      ...EMPTY_STORE,
      schedule: [
        { id: "s1", date: "2026-12-15", time: "10:00", title: "会議", category: "", done: false },
        { id: "s2", date: "2026-12-15", time: "11:00", title: "昼食", category: "", done: false },
      ],
    };
    const { api } = await boot({ store, presence: MANUAL });
    click("launcher:schedule");
    await flush();
    const scheduleCount = String(document.querySelectorAll(".schedule-row").length);
    expect([api.requests[0], scheduleCount]).toEqual([{ kind: "greeting" }, "2"]);
  });

  it("ランチャーで、開いているパネルと同じ項目をもう一度押すとパネルが閉じ、panel-open のセリフの要求は最初の 1 回だけになる", async () => {
    const { api } = await boot({ store: ORCA_STORE, link: "connected" });
    click("launcher:tasks");
    await flush();
    const opened = marks().includes("panel");
    click("launcher:tasks");
    await flush();
    expect([
      opened,
      marks().includes("panel"),
      api.requests.filter((trigger) => trigger.kind === "panel-open").length,
    ]).toEqual([true, false, 1]);
  });

  it("ts-boot-panel: ニュースのパネルは取得した RSS を保存する", async () => {
    const { api } = await boot();
    click("launcher:news");
    await sleep(60);
    expect(api.mutations.map((mutation) => mutation.op)).toEqual(["news.ingest-rss"]);
  });

  it("th-boot-hide-window: 設定パネルの「お部屋を閉じる」は在席の close になり、ウィンドウを隠して hidden を送る", async () => {
    const { api, platform } = await boot();
    click("launcher:settings");
    await sleep(20);
    click(UI_MARKS.windowHide);
    expect({ hidden: platform.calls.hidden, sent: api.sentPresence.at(-1) }).toEqual({ hidden: 1, sent: "hidden" });
  });
});

describe("renderer の組み立て: 天気", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("th-boot-weather-visible: 手動で表示した時に天気を取り、非表示になると取らない", async () => {
    const { api, timers } = await boot({ presence: HIDDEN });
    const callsAtBoot = api.weather.calls.length;
    api.emit.presence(MANUAL);
    await flush();
    const callsAfterManual = api.weather.calls.length;
    api.emit.presence(HIDDEN);
    await timers.advance(WEATHER.cacheMs * 2);
    expect([callsAtBoot, callsAfterManual, api.weather.calls.length, timers.size()]).toEqual([0, 1, 1, 0]);
  });

  it("th-boot-weather-settings: 保存データの天気の地点が変わると、天気を取り直してウィジェットの都市名が変わる", async () => {
    const { api } = await boot();
    const cityAtBoot = widgetCity();
    api.weather.reply = { ok: true, value: { ...WEATHER_VIEW, city: "大阪" } };
    api.emit.store(withCity(EMPTY_STORE, "大阪"));
    await flush();
    expect([cityAtBoot, widgetCity()]).toEqual(["東京", "大阪"]);
  });

  it("th-boot-weather-speech: 天気の詳細を開くと weather-open のセリフを 1 回要求し、取得中に開いた時は要求しない", async () => {
    const pending = gate();
    const { api } = await boot({ weatherGate: pending.promise });
    const spoken = (): readonly SpeechTrigger[] => api.requests.filter((trigger) => trigger.kind === "weather-open");
    click(UI_MARKS.weatherWidget);
    const triggersWhenLoading = [...spoken()];
    click(UI_MARKS.weatherWidget);
    pending.open();
    await flush();
    click(UI_MARKS.weatherWidget);
    expect([spoken(), triggersWhenLoading]).toEqual([[{ kind: "weather-open" }], []]);
  });

  it("th-boot-exclusive: メニューを開くと天気の詳細が閉じ、天気の詳細を開くとメニューが閉じ、パネルを開くと天気の詳細が閉じる", async () => {
    await boot();
    const panelTitle = (): string | null => document.querySelector(selectorOf(UI_MARKS.panel))?.getAttribute("aria-label") ?? null;
    click(UI_MARKS.weatherWidget);
    click(UI_MARKS.launcherHandle);
    const menuOpened = { menu: expanded(UI_MARKS.launcherHandle), popover: expanded(UI_MARKS.weatherWidget) };
    click(UI_MARKS.weatherWidget);
    const popoverOpened = { menu: expanded(UI_MARKS.launcherHandle), popover: expanded(UI_MARKS.weatherWidget) };
    click(UI_MARKS.launcherHandle);
    click("launcher:schedule");
    click(UI_MARKS.weatherWidget);
    const popoverBeforePanel = expanded(UI_MARKS.weatherWidget);
    await flush();
    expect([menuOpened, popoverOpened, popoverBeforePanel, { panel: panelTitle(), popover: expanded(UI_MARKS.weatherWidget) }]).toEqual([
      { menu: true, popover: false },
      { menu: false, popover: true },
      true,
      { panel: LAUNCHER_ITEMS.schedule.title, popover: false },
    ]);
  });
});

describe("renderer の組み立て: ステージとの配線", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    for (const name of ["--bar-inset", "--fab-lift"]) document.documentElement.style.removeProperty(name);
  });

  it("th-boot-insets: チャット欄の高さ 44・スタックの高さ 100 の時、--bar-inset は 64px、--fab-lift は 164px、ステージの下端の空きは 164。スタックが無い時 --fab-lift は 0px。未接続になるとすべて 0", async () => {
    const BAR_HEIGHT_PX = 44;
    const STACK_HEIGHT_PX = 100;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element): DOMRect {
      const owner = this.getAttribute(UI_ATTRIBUTE);
      if (owner === UI_MARKS.chatBar) return new DOMRect(0, 0, 0, BAR_HEIGHT_PX);
      return new DOMRect(0, 0, 0, owner === "item-stack" && this.childElementCount > 0 ? STACK_HEIGHT_PX : 0);
    });
    const root = document.documentElement.style;
    stubViewport(767);
    const { api, stage } = await boot({ store: ORCA_STORE, link: "disconnected" });
    api.emit.link("connected");
    const bar =root.getPropertyValue("--bar-inset");
    const lift = root.getPropertyValue("--fab-lift");
    const inset = stage.insets.at(-1);
    api.emit.store(storeWith({ chats: [chat("home", true)] }));
    const liftNoStack = root.getPropertyValue("--fab-lift");
    api.emit.store(ORCA_STORE);
    api.emit.link("disconnected");
    const afterDisconnect = [root.getPropertyValue("--bar-inset"), root.getPropertyValue("--fab-lift"), stage.insets.at(-1)];
    expect({ bar, lift, liftNoStack, inset, afterDisconnect }).toEqual({
      bar: "64px",
      lift: "164px",
      liftNoStack: "0px",
      inset: 164,
      afterDisconnect: ["0px", "0px", 0],
    });
  });

  it("th-boot-insets: これまでの --stack-inset は設定しない", async () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, 0, 100));
    const { api, hudRoot } = await boot({ store: ORCA_STORE, link: "disconnected" });
    api.emit.link("connected");
    expect([hudRoot, document.documentElement].map((element) => element.style.getPropertyValue("--stack-inset"))).toEqual(["", ""]);
  });

  it("th-boot-framing: 起動時の保存データの画角（chest）が、ステージの起動の直後に渡り、その後の設定の変更も渡る", async () => {
    const store = withFraming(EMPTY_STORE, "chest");
    const { api, stage } = await boot({ store });
    const atBoot = stage.framings[0];
    api.emit.store(withFraming(store, "waist"));
    expect({ atBoot, afterChange: stage.framings }).toEqual({ atBoot: "chest", afterChange: ["chest", "waist"] });
  });

  it("th-boot-pointer: ポインタの位置が、描画先の左上を (-1, -1)、右下を (1, 1) としてステージへ渡る", async () => {
    const { canvas, stage } = await boot({ presence: AUTO });
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 50, 400, 200));
    for (const [clientX, clientY] of [
      [100, 50],
      [500, 250],
      [300, 150],
    ] as const) {
      window.dispatchEvent(new MouseEvent("pointermove", { clientX, clientY }));
    }
    expect(stage.pointers).toEqual([
      [-1, -1],
      [1, 1],
      [0, 0],
    ]);
  });

  it("th-boot-hidden: 非表示になると、ステージを見えなくし、待たせているセリフを捨てる", async () => {
    const { studio, api, stage, advance } = await boot({ presence: AUTO });
    api.emit.push(studio.payloadOf("一つ目"));
    api.emit.push(studio.payloadOf("二つ目"));
    api.emit.presence(HIDDEN);
    await advance(2000);
    expect({ visible: stage.visibleCalls, bubble: text(UI_MARKS.bubble) }).toEqual({ visible: [true, false], bubble: "" });
  });

  it("在席の通知の onBattery が、ステージの省電力の設定へ渡る", async () => {
    const { api, stage } = await boot({ presence: AUTO });
    api.emit.presence({ ...AUTO, onBattery: true });
    api.emit.presence({ ...AUTO, onBattery: false });
    expect(stage.batteryCalls).toEqual([false, true, false]);
  });
});

describe("renderer の組み立て: 行動とクリック", () => {
  it("ts-boot-click: キャラクターに当たるクリックの後、行動が進むと tap のセリフを要求する。当たらないクリックでは要求しない", async () => {
    const { stage, api, advance, clickCanvas } = await boot({ presence: MANUAL });
    stage.hit.current = false;
    clickCanvas();
    await advance(2000);
    const requestsAfterMiss = [...api.requests];
    stage.hit.current = true;
    clickCanvas();
    await advance(2000);
    const requestsAfterHit = [...api.requests];
    expect([
      requestsAfterHit.some((trigger) => trigger.kind === "tap"),
      requestsAfterMiss.some((trigger) => trigger.kind === "tap"),
    ]).toEqual([true, false]);
  });

  it("th-boot-click-tap: 手動で表示中に、正面のキャラクターをクリックすると tap のセリフを要求し、自動表示中のクリックでは要求しない", async () => {
    const { api, advance, clickCanvas } = await boot({ presence: AUTO });
    const taps = (): readonly string[] => api.requests.filter((trigger) => trigger.kind === "tap").map((trigger) => trigger.kind);
    clickCanvas();
    await advance(2000);
    const autoTriggers = taps();
    api.emit.presence(MANUAL);
    await advance(500);
    clickCanvas();
    await advance(2000);
    expect([taps(), autoTriggers]).toEqual([["tap"], []]);
  });

  it("手動表示のまま自律で歩いているキャラクターをクリックすると、正面に戻り着いた時に tap のセリフを要求する", async () => {
    const WALKING: PresenceNotice = { mode: "manual", intent: "autonomous", onBattery: false };
    const { stage, api, advance, clickCanvas } = await boot({ presence: WALKING });
    const taps = (): number => api.requests.filter((trigger) => trigger.kind === "tap").length;
    const stateNow = (): string | undefined => stage.frameRef.current?.(0).pose.state;
    await advance(12000);
    const stateBeforeClick = stateNow();
    clickCanvas();
    const tapsAtClick = taps();
    await advance(6000);
    expect([stateBeforeClick, tapsAtClick, stateNow(), taps()]).toEqual(["roam_walk", 0, "front", 1]);
  });
});

describe("renderer の組み立て: セリフの再生", () => {
  it("ts-boot-presence: 在席が manual になると挨拶のセリフを要求し、hidden になるとステージを止めて再生中の音声も止める", async () => {
    const { studio, stage, api, advance } = await boot({ presence: AUTO });
    api.emit.presence(MANUAL);
    await advance(300);
    api.emit.presence(HIDDEN);
    expect([api.requests[0], stage.visibleCalls.at(-1), studio.audioStops()]).toEqual([{ kind: "greeting" }, false, 1]);
  });

  it("ts-boot-push: main から続けて届いた 2 つのセリフは、1 つ目が終わってから 2 つ目が出る。どちらも最後まで出る", async () => {
    const { studio, api, advance } = await boot({ presence: AUTO });
    api.emit.push(studio.payloadOf("一つ目"));
    api.emit.push(studio.payloadOf("二つ目"));
    await advance(4000);
    expect(studio.finishedTexts()).toEqual(["一つ目", "二つ目"]);
  });

  it("ts-boot-greeting-order: manual になった時の挨拶と、同時に届いた知らせは、挨拶が終わってから知らせが出る", async () => {
    const { studio, api, advance } = await boot({ presence: AUTO });
    api.emit.presence(MANUAL);
    api.emit.push(studio.payloadOf("お知らせです"));
    await advance(4000);
    expect(studio.finishedTexts()).toEqual([FIXED_LINES["greet-morning"].text, "お知らせです"]);
  });

  it("ts-boot-tap-interrupt: 知らせの再生中にキャラクターをクリックすると、知らせを止めて呼びかけのセリフが出る", async () => {
    const { studio, api, advance, clickCanvas } = await boot({ presence: MANUAL });
    await advance(3000);
    api.emit.push(studio.payloadOf("お知らせです"));
    await advance(300);
    clickCanvas();
    await advance(4000);
    expect([studio.audioStops() > 0, text("bubble"), studio.finishedTexts().includes("お知らせです")]).toEqual([
      true,
      FIXED_LINES["tap-1"].text,
      false,
    ]);
  });

  it("ts-boot-queue-resume: 知らせが 2 件待っている時にクリックで割り込むと、呼びかけのセリフが終わってから、残りの知らせが続く", async () => {
    const { studio, api, advance, clickCanvas } = await boot({ presence: MANUAL });
    await advance(3000);
    api.emit.push(studio.payloadOf("一つ目"));
    api.emit.push(studio.payloadOf("二つ目"));
    await advance(300);
    clickCanvas();
    await advance(5000);
    expect(studio.finishedTexts().slice(-2)).toEqual([FIXED_LINES["tap-1"].text, "二つ目"]);
  });

  it("th-session-interrupt: weather-open のセリフは、再生中の push のセリフを止めて直ちに再生され、終わると待たせたセリフが続く", async () => {
    const { studio, api, advance } = await boot({ presence: AUTO });
    api.emit.push(studio.payloadOf("push-1"));
    api.emit.push(studio.payloadOf("push-2"));
    await advance(300);
    click(UI_MARKS.weatherWidget);
    await advance(5000);
    expect(studio.playedTexts()).toEqual(["push-1（中断）", "open-weather", "push-2"]);
  });
});

describe("renderer の組み立て: ステージが無い間のセリフ", () => {
  const FAILED: StageResult = { ok: false, code: "asset-load-failed" };

  const stubAnimationFrames = () => {
    const waiting: ((nowMs: number) => void)[] = [];
    const clock = { nowMs: 0 };
    vi.stubGlobal("requestAnimationFrame", (callback: (nowMs: number) => void): number => {
      waiting.push(callback);
      return waiting.length;
    });
    return {
      run: async (ms: number): Promise<void> => {
        for (const _ of Array.from({ length: Math.ceil(ms / STEP_MS) })) {
          clock.nowMs += STEP_MS;
          for (const callback of waiting.splice(0)) callback(clock.nowMs);
          await flush();
        }
      },
    };
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("ステージの起動に失敗しても、main から届いたセリフは、起動失敗の文言の後に吹き出しへ出る", async () => {
    const frames = stubAnimationFrames();
    const { studio, api } = await boot({ stage: FAILED, presence: AUTO });
    const failed = text("bubble");
    api.emit.push(studio.payloadOf("MCP からの発話"));
    await frames.run(2000);
    expect([failed, text("bubble")]).toEqual([UI_MESSAGES.sceneFailed, "MCP からの発話"]);
  });

  it("ステージの起動に失敗しても、手動表示の挨拶は吹き出しに出る", async () => {
    const frames = stubAnimationFrames();
    await boot({ stage: FAILED, presence: MANUAL });
    await frames.run(2000);
    expect(text("bubble")).toBe(FIXED_LINES["greet-morning"].text);
  });
});

describe("renderer の組み立て: モデルの起動と切り替え", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("th-boot-model: 一覧から決めた描くモデルで bootStage を呼び、部屋の背景をそのモデルの backgroundUrl の画像にする。設定のパネルでモデルを選ぶと、いまの保存データの settings の display.model だけを差し替えた settings.update を送り、保存データが変わるとそのモデルへ切り替える", async () => {
    const saved = withModel(withFraming(EMPTY_STORE, "chest"), MINI_REF);
    const { api, bootCalls, background, stage } = await boot({ store: saved });
    const bootedWith = bootCalls.at(0);
    const backgroundSrc = assetOf(background.getAttribute("src"));
    const current = withCity(saved, "大阪");
    api.emit.store(current);
    click("launcher:settings");
    await flush();
    fill(mark<HTMLSelectElement>(UI_MARKS.modelSelect), modelKeyOf(DEFAULT_MODEL), "change");
    const sent = settingsUpdates(api.mutations);
    const expectedUpdate = [
      { op: "settings.update", settings: { ...current.settings, display: { ...current.settings.display, model: DEFAULT_MODEL } } },
    ];
    expect([bootedWith, backgroundSrc, sent]).toEqual([MINI_ENTRY.rootUrl, MINI_ENTRY.backgroundUrl, expectedUpdate]);
    api.emit.store(withModel(current, DEFAULT_MODEL));
    await flush();
    expect([bootCalls.length, stage.modelLoads.map((source) => source.rootUrl), assetOf(background.getAttribute("src"))]).toEqual([
      1,
      [DEFAULT_ENTRY.rootUrl],
      DEFAULT_ENTRY.backgroundUrl,
    ]);
  });

  it("th-boot-model-fallback: 一覧を取れない時は既定のモデルで 1 回だけ起動して clientReady まで進む。選んだモデルの起動に失敗したら既定で起動し、描画先は failed にならず知らせは 1 つ。既定も失敗したら failed で runtime は 1 つだけ作られ、再読込を押すと起動をやり直し、やり直しも失敗すると runtime は 1 つのまま failed", async () => {
    const runtimes = vi.spyOn(characterRuntime, "createCharacterRuntime");
    const listFailed = await boot({ models: () => Promise.reject(new Error("model:list failed")) });
    const listRejected = {
      bootCalls: listFailed.bootCalls,
      readyCalls: listFailed.api.calls.clientReady,
      started: listFailed.stage.frameRef.current !== null,
    };
    const mini = await boot({ store: withModel(EMPTY_STORE, MINI_REF), failRoots: [MINI_ENTRY.rootUrl] });
    await mini.advance(TELL_MS);
    const userFails = {
      bootCalls: mini.bootCalls,
      stageState: mini.canvas.getAttribute(STAGE_STATE.attribute),
      announced: announcedIn(mini.bubbles.shown()),
    };
    runtimes.mockClear();
    const both = await boot({ store: withModel(EMPTY_STORE, MINI_REF), failRoots: [MINI_ENTRY.rootUrl, DEFAULT_ENTRY.rootUrl] });
    const runtimeCount = runtimes.mock.calls.length;
    click("launcher:settings");
    await flush();
    const reloadDisabled = mark<HTMLButtonElement>(UI_MARKS.modelReload)?.disabled;
    click(UI_MARKS.modelReload);
    await sleep(20);
    const bothFail = {
      runtimeCount,
      bootCallsAfterReload: both.bootCalls.length,
      runtimesAfterReload: runtimes.mock.calls.length,
      stageState: both.canvas.getAttribute(STAGE_STATE.attribute),
      reloadDisabled,
    };
    expect([
      listRejected.bootCalls,
      listRejected.readyCalls,
      userFails.bootCalls,
      userFails.stageState,
      userFails.announced,
      bothFail.runtimeCount,
      bothFail.bootCallsAfterReload,
      bothFail.runtimesAfterReload,
    ]).toEqual([[DEFAULT_ENTRY.rootUrl], 1, [MINI_ENTRY.rootUrl, DEFAULT_ENTRY.rootUrl], STAGE_STATE.ready, [UI_MESSAGES.modelFallback], 1, 4, 1]);
    expect([listRejected.started, bothFail.stageState, bothFail.reloadDisabled]).toEqual([true, STAGE_STATE.failed, false]);
  });

  it("th-boot-model-notice: 在席が hidden のまま起動し、一覧で invalid のモデルを選んでいて既定のモデルへ戻した後、在席が manual に変わると、挨拶の後に modelFallback が吹き出しに出て残る。auto に変わった時は直ちに出る", async () => {
    const store = withModel(EMPTY_STORE, BROKEN_REF);
    const manual = await boot({ store, presence: HIDDEN });
    const announcedWhileHidden = announcedIn(manual.bubbles.shown());
    manual.api.emit.presence(MANUAL);
    await manual.advance(TELL_MS * 2);
    const bubbleTextsAfterManual = manual.bubbles.shown();
    const auto = await boot({ store, presence: HIDDEN });
    auto.api.emit.presence(AUTO);
    await auto.advance(TELL_MS * 2);
    const bubbleTextsAfterAuto = auto.bubbles.shown();
    expect([bubbleTextsAfterManual.at(-1), bubbleTextsAfterAuto.at(-1)]).toEqual([UI_MESSAGES.modelFallback, UI_MESSAGES.modelFallback]);
    const greetingAt = bubbleTextsAfterManual.indexOf(FIXED_LINES["greet-morning"].text);
    expect([announcedWhileHidden, greetingAt >= 0 && greetingAt < bubbleTextsAfterManual.indexOf(UI_MESSAGES.modelFallback)]).toEqual([
      [],
      true,
    ]);
  });

  it.each<{ readonly name: string; readonly reply: () => ReturnType<PlatformPort["openModelsFolder"]>; readonly bubble: string }>([
    { name: "失敗（model-folder-failed）", reply: async () => ({ ok: false, code: "model-folder-failed" }), bubble: UI_MESSAGES.modelFolderFailed },
    { name: "例外", reply: () => Promise.reject(new Error("platform down")), bubble: UI_MESSAGES.modelFolderFailed },
    { name: "成功", reply: async () => ({ ok: true, value: true }), bubble: "panel-open" },
  ])("th-boot-model-folder: 設定のパネルのフォルダを開くが $name で終わると、吹き出しは「$bubble」になる", async ({ reply, bubble }) => {
    const { platform, advance } = await boot();
    vi.spyOn(platform.platform, "openModelsFolder").mockImplementation(reply);
    click("launcher:settings");
    await flush();
    click(UI_MARKS.modelFolderOpen);
    await flush();
    await advance(TELL_MS);
    expect(text(UI_MARKS.bubble)).toBe(bubble);
  });
});

describe("renderer の組み立て: 起動の失敗の後のやり直し", () => {
  const RETRY_REMOTE: ConnectionConfig = { mode: "remote", url: "http://192.168.0.120:47821", token: "q7Vt2Lm9Xc4Rb8Np1Kd6Hs3Fw0Jy5Gz-Ua_Te2Ok8Bi" };
  const RETRY_NEXT: ConnectionConfig = { mode: "remote", url: "http://192.168.0.121:47821", token: "Zr4Wq8Ny2Lb6Tc0Vm3Xd7Hs1Kf5Gj9Pa-Ue_Io4Ah2" };
  const stageOf = (canvas: HTMLElement): string | null => canvas.getAttribute(STAGE_STATE.attribute);

  const stubFrames = async () => {
    const waiting = new Map<number, (nowMs: number) => void>();
    const clock = { nowMs: 0, next: 1 };
    vi.stubGlobal("requestAnimationFrame", (callback: (nowMs: number) => void): number => {
      const handle = clock.next;
      clock.next += 1;
      waiting.set(handle, callback);
      return handle;
    });
    vi.stubGlobal("cancelAnimationFrame", (handle: number): void => {
      waiting.delete(handle);
    });
    await sleep(50);
    const earlierLoops = new Set(waiting.values());
    return {
      pending: (): number => [...waiting.values()].filter((callback) => !earlierLoops.has(callback)).length,
      run: async (ms: number): Promise<void> => {
        for (const _ of Array.from({ length: Math.ceil(ms / STEP_MS) })) {
          clock.nowMs += STEP_MS;
          const due = [...waiting.values()];
          waiting.clear();
          for (const callback of due) callback(clock.nowMs);
          await flush();
        }
      },
    };
  };

  const watchListeners = (target: HTMLElement, type: string): (() => number) => {
    const added = vi.spyOn(target, "addEventListener");
    const removed = vi.spyOn(target, "removeEventListener");
    const lastAt = (calls: readonly (readonly unknown[])[], order: readonly number[], listener: unknown): number =>
      Math.max(-1, ...calls.flatMap((call, index) => (call[0] === type && call[1] === listener ? [order[index] ?? -1] : [])));
    return (): number => {
      const listeners = new Set(added.mock.calls.filter((call) => call[0] === type).map((call) => call[1]));
      return [...listeners].filter(
        (listener) => lastAt(added.mock.calls, added.mock.invocationCallOrder, listener) > lastAt(removed.mock.calls, removed.mock.invocationCallOrder, listener),
      ).length;
    };
  };

  const flakyStage = () => {
    const stage = createStage();
    const broken = { current: true };
    const bootStage = async (_source: StageModelSource): Promise<StageResult> =>
      broken.current ? { ok: false, code: "asset-load-failed" } : { ok: true, value: stage.handles };
    return { stage, broken, bootStage };
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("th-boot-model-retry: 選んだモデルも既定も読めず failed になった後、資産が読めるようになってから再読込を押すと、一覧を取り直して起動をやり直し、描画先が ready になる。古い runtime の requestAnimationFrame のループと canvas のリスナーは止まり、フレームを回すのはステージの 1 本だけ", async () => {
    const frames = await stubFrames();
    const flaky = flakyStage();
    const harness = launch({ store: withModel(EMPTY_STORE, MINI_REF), bootStage: flaky.bootStage });
    const clickListeners = watchListeners(harness.canvas, "click");
    await harness.booted;
    await flush();
    await frames.run(300);
    const failed = {
      modelList: harness.api.calls.modelList,
      bootCalls: [...harness.bootCalls],
      stage: stageOf(harness.canvas),
      pendingFrames: frames.pending(),
      clickListeners: clickListeners(),
    };
    flaky.broken.current = false;
    click("launcher:settings");
    await flush();
    click(UI_MARKS.modelReload);
    await sleep(20);
    await frames.run(300);
    expect(failed).toEqual({
      modelList: 1,
      bootCalls: [MINI_ENTRY.rootUrl, DEFAULT_ENTRY.rootUrl],
      stage: STAGE_STATE.failed,
      pendingFrames: 1,
      clickListeners: 1,
    });
    expect({
      modelList: harness.api.calls.modelList,
      bootCalls: harness.bootCalls,
      stage: stageOf(harness.canvas),
      pendingFrames: frames.pending(),
      stageDriven: flaky.stage.frameRef.current !== null,
      clickListeners: clickListeners(),
    }).toEqual({
      modelList: 2,
      bootCalls: [MINI_ENTRY.rootUrl, DEFAULT_ENTRY.rootUrl, MINI_ENTRY.rootUrl],
      stage: STAGE_STATE.ready,
      pendingFrames: 0,
      stageDriven: true,
      clickListeners: 1,
    });
  });

  it("th-boot-model-retry: 最初の open で clientReady の返りを待つ間に、起動の失敗の後の再読込でやり直しが成功しても、start するのは新しい runtime だけ", async () => {
    const frames = await stubFrames();
    const flaky = flakyStage();
    const harness = launch({ store: withModel(EMPTY_STORE, MINI_REF), bootStage: flaky.bootStage });
    const ready = gate();
    harness.api.gates.set("client-ready", ready.promise);
    const clickListeners = watchListeners(harness.canvas, "click");
    await sleep(20);
    const waitingReady = { clientReady: harness.api.calls.clientReady, stage: stageOf(harness.canvas) };
    flaky.broken.current = false;
    click("launcher:settings");
    await flush();
    click(UI_MARKS.modelReload);
    await sleep(20);
    ready.open();
    await harness.booted;
    await flush();
    await frames.run(300);
    expect(waitingReady).toEqual({ clientReady: 1, stage: STAGE_STATE.failed });
    expect({
      bootCalls: harness.bootCalls,
      stage: stageOf(harness.canvas),
      pendingFrames: frames.pending(),
      stageDriven: flaky.stage.frameRef.current !== null,
      clickListeners: clickListeners(),
    }).toEqual({
      bootCalls: [MINI_ENTRY.rootUrl, DEFAULT_ENTRY.rootUrl, MINI_ENTRY.rootUrl],
      stage: STAGE_STATE.ready,
      pendingFrames: 0,
      stageDriven: true,
      clickListeners: 1,
    });
  });

  it("th-boot-model-retry: failed になった後、保存せずに reconnecting から open に戻ってもやり直さず、接続の設定を別のサーバーへ保存した後の最初の open で、一覧を取り直して起動をやり直し、描画先が ready になる", async () => {
    const flaky = flakyStage();
    const store = withModel(EMPTY_STORE, MINI_REF);
    const { api, bootCalls, canvas } = await boot({ store, savedConnection: { ok: true, value: RETRY_REMOTE }, bootStage: flaky.bootStage });
    flaky.broken.current = false;
    api.emit.connection("reconnecting");
    api.emit.connection("open");
    await sleep(20);
    const reopened = { modelList: api.calls.modelList, bootCalls: [...bootCalls], stage: stageOf(canvas) };
    click("launcher:settings");
    await sleep(20);
    click(settingsTab("connection"));
    fill(mark<HTMLSelectElement>(UI_MARKS.connectionMode), RETRY_NEXT.mode, "change");
    fill(mark<HTMLInputElement>(UI_MARKS.connectionUrl), RETRY_NEXT.url);
    fill(mark<HTMLInputElement>(UI_MARKS.connectionToken), RETRY_NEXT.token);
    click(UI_MARKS.connectionSave);
    await sleep(20);
    api.emit.store(store);
    api.emit.connection("open");
    await sleep(20);
    expect(reopened).toEqual({ modelList: 1, bootCalls: [MINI_ENTRY.rootUrl, DEFAULT_ENTRY.rootUrl], stage: STAGE_STATE.failed });
    expect({ modelList: api.calls.modelList, clientReady: api.calls.clientReady, bootCalls, stage: stageOf(canvas) }).toEqual({
      modelList: 2,
      clientReady: 2,
      bootCalls: [MINI_ENTRY.rootUrl, DEFAULT_ENTRY.rootUrl, MINI_ENTRY.rootUrl],
      stage: STAGE_STATE.ready,
    });
  });

  it("th-boot-model-retry: failed になった後、保存データの settings.display.model が変わると、一覧を取り直してそのモデルで起動をやり直し、描画先が ready になり、吹き出しに残っていた sceneFailed を空にする", async () => {
    const flaky = flakyStage();
    const { api, bootCalls, canvas } = await boot({ store: withModel(EMPTY_STORE, MINI_REF), bootStage: flaky.bootStage });
    const failedBubble = text(UI_MARKS.bubble);
    flaky.broken.current = false;
    api.emit.store(withModel(EMPTY_STORE, DEFAULT_MODEL));
    await sleep(20);
    expect({ modelList: api.calls.modelList, bootCalls, stage: stageOf(canvas) }).toEqual({
      modelList: 2,
      bootCalls: [MINI_ENTRY.rootUrl, DEFAULT_ENTRY.rootUrl, DEFAULT_ENTRY.rootUrl],
      stage: STAGE_STATE.ready,
    });
    expect({ failedBubble, recoveredBubble: text(UI_MARKS.bubble) }).toEqual({ failedBubble: UI_MESSAGES.sceneFailed, recoveredBubble: "" });
  });

  it("th-boot-model-retry: failed になった後、接続の設定を保存した後の最初の open でやり直しが成功すると、吹き出しに残っていた sceneFailed を空にする", async () => {
    const flaky = flakyStage();
    const store = withModel(EMPTY_STORE, MINI_REF);
    const { api } = await boot({ store, savedConnection: { ok: true, value: RETRY_REMOTE }, bootStage: flaky.bootStage });
    api.gates.set("panel-open", new Promise<void>(() => undefined));
    const failedBubble = text(UI_MARKS.bubble);
    flaky.broken.current = false;
    click("launcher:settings");
    await sleep(20);
    click(settingsTab("connection"));
    fill(mark<HTMLSelectElement>(UI_MARKS.connectionMode), RETRY_NEXT.mode, "change");
    fill(mark<HTMLInputElement>(UI_MARKS.connectionUrl), RETRY_NEXT.url);
    fill(mark<HTMLInputElement>(UI_MARKS.connectionToken), RETRY_NEXT.token);
    click(UI_MARKS.connectionSave);
    await sleep(20);
    api.emit.store(store);
    api.emit.connection("open");
    await sleep(20);
    expect({ failedBubble, modelList: api.calls.modelList, recoveredBubble: text(UI_MARKS.bubble) }).toEqual({
      failedBubble: UI_MESSAGES.sceneFailed,
      modelList: 2,
      recoveredBubble: "",
    });
  });

  it("th-boot-model-retry: failed になった後に別のセリフが吹き出しに出ていれば、やり直しが成功してもそのセリフは消さない", async () => {
    const frames = await stubFrames();
    const flaky = flakyStage();
    const { api, studio } = await boot({ store: withModel(EMPTY_STORE, MINI_REF), bootStage: flaky.bootStage });
    api.emit.push(studio.payloadOf("MCP からの発話"));
    await frames.run(TELL_MS);
    const spokenBubble = text(UI_MARKS.bubble);
    flaky.broken.current = false;
    api.emit.store(withModel(EMPTY_STORE, DEFAULT_MODEL));
    await sleep(20);
    expect({ spokenBubble, recoveredBubble: text(UI_MARKS.bubble), modelList: api.calls.modelList }).toEqual({
      spokenBubble: "MCP からの発話",
      recoveredBubble: "MCP からの発話",
      modelList: 2,
    });
  });

  it("th-boot-model-retry: 在席が hidden の間にやり直しが失敗して sceneFailed を保留し、次のやり直しが成功した後に表示へ戻っても、保留した sceneFailed を出さない", async () => {
    const flaky = flakyStage();
    const { api } = await boot({ store: withModel(EMPTY_STORE, MINI_REF), bootStage: flaky.bootStage, presence: HIDDEN });
    api.emit.store(withModel(EMPTY_STORE, DEFAULT_MODEL));
    await sleep(20);
    flaky.broken.current = false;
    api.emit.store(withModel(EMPTY_STORE, MINI_REF));
    await sleep(20);
    api.emit.presence(AUTO);
    for (const _ of Array.from({ length: Math.ceil(TELL_MS / STEP_MS) })) {
      flaky.stage.frameRef.current?.(STEP_MS);
      await flush();
    }
    expect({ modelList: api.calls.modelList, bubble: text(UI_MARKS.bubble) }).toEqual({ modelList: 3, bubble: "" });
  });

  it("th-boot-model-retry: 起動のやり直しも失敗すると、押すたびに sceneFailed を吹き出しに出し直し、描画先は failed のまま", async () => {
    const frames = await stubFrames();
    const flaky = flakyStage();
    const { bootCalls, canvas, bubbles } = await boot({ store: withModel(EMPTY_STORE, MINI_REF), bootStage: flaky.bootStage });
    click("launcher:settings");
    await flush();
    click(UI_MARKS.modelReload);
    await sleep(20);
    await frames.run(TELL_MS);
    click(UI_MARKS.modelReload);
    await sleep(20);
    await frames.run(TELL_MS);
    expect({
      bootCalls: bootCalls.length,
      stage: stageOf(canvas),
      sceneFailed: announcedIn(bubbles.shown()).filter((shown) => shown === UI_MESSAGES.sceneFailed).length,
    }).toEqual({ bootCalls: 6, stage: STAGE_STATE.failed, sceneFailed: 3 });
  });

  it("th-boot-model-retry: やり直しの起動の途中にモデルの選び直しが来ると、後のモデルだけを描き、ステージを 2 つ目に作らず、runtime の入れ替えは 1 回", async () => {
    const runtimes = vi.spyOn(characterRuntime, "createCharacterRuntime");
    const stage = createStage();
    const retryBoot = gate();
    const mode: { current: "broken" | "gated" } = { current: "broken" };
    const bootStage = async (_source: StageModelSource): Promise<StageResult> => {
      if (mode.current === "broken") return { ok: false, code: "asset-load-failed" };
      await retryBoot.promise;
      return { ok: true, value: stage.handles };
    };
    const { api, bootCalls, canvas } = await boot({ store: withModel(EMPTY_STORE, MINI_REF), bootStage });
    const runtimesAtFailure = runtimes.mock.calls.length;
    mode.current = "gated";
    click("launcher:settings");
    await flush();
    click(UI_MARKS.modelReload);
    await sleep(20);
    api.emit.store(withModel(EMPTY_STORE, DEFAULT_MODEL));
    await sleep(20);
    retryBoot.open();
    await sleep(20);
    expect({
      bootCalls,
      loads: stage.modelLoads.map((source) => source.rootUrl),
      runtimesAfterFailure: runtimes.mock.calls.length - runtimesAtFailure,
      stage: stageOf(canvas),
    }).toEqual({
      bootCalls: [MINI_ENTRY.rootUrl, DEFAULT_ENTRY.rootUrl, MINI_ENTRY.rootUrl],
      loads: [DEFAULT_ENTRY.rootUrl],
      runtimesAfterFailure: 1,
      stage: STAGE_STATE.ready,
    });
  });
});

const WIDE_WIDTH = 1280;

const reopenNews = async (): Promise<void> => {
  click(UI_MARKS.paneToggle);
  await flush();
  click("launcher:news");
  await flush();
};

describe("renderer の組み立て: ニュースの 2 ペイン", () => {
  beforeEach(() => {
    stubViewport(WIDE_WIDTH);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const linked = (url: string | null): NewsItem => ({
    id: "n1",
    source: "rss",
    title: "記事",
    summary: null,
    url,
    tag: "tag",
    publishedAt: AT,
    reactionText: null,
  });

  it.each<{ readonly name: string; readonly reply: () => ReturnType<PlatformPort["openExternal"]>; readonly bubble: string }>([
    { name: "失敗（open-failed）", reply: async () => ({ ok: false, code: "open-failed" }), bubble: UI_MESSAGES.newsOpenFailed },
    { name: "例外", reply: () => Promise.reject(new Error("platform down")), bubble: UI_MESSAGES.newsOpenFailed },
    { name: "成功", reply: async () => ({ ok: true, value: true }), bubble: "panel-open" },
  ])("tw-news-wire: 元の記事を開くが $name で終わると、吹き出しは「$bubble」になる", async ({ reply, bubble }) => {
    const { platform, advance } = await boot({ store: { ...EMPTY_STORE, news: [linked("https://example.com/n1")] } });
    const open = vi.spyOn(platform.platform, "openExternal").mockImplementation(reply);
    await reopenNews();
    click(UI_MARKS.newsOpenLink);
    await flush();
    await advance(TELL_MS);
    expect([open.mock.calls, text(UI_MARKS.bubble)]).toEqual([[["https://example.com/n1"]], bubble]);
  });

  it("tw-news-wire: 反応のボタンで news-reaction のセリフを要求する", async () => {
    const { api, advance } = await boot({ store: { ...EMPTY_STORE, news: [linked(null)] }, presence: MANUAL });
    await advance(3000);
    await reopenNews();
    click(UI_MARKS.newsReact);
    await advance(3000);
    expect(api.requests.filter((trigger) => trigger.kind === "news-reaction")).toEqual([{ kind: "news-reaction", newsId: "n1" }]);
  });
});

describe("renderer の組み立て: ページの表示状態とセリフ", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const setVisibility = (state: "hidden" | "visible"): void => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
    document.dispatchEvent(new Event("visibilitychange"));
  };

  it("ページが非表示（最小化など）になると、再生中のセリフを止める。待っていたセリフは残り、表示に戻ると続きが流れる", async () => {
    const { studio, api, advance } = await boot({ presence: AUTO });
    api.emit.push(studio.payloadOf("一つ目"));
    api.emit.push(studio.payloadOf("二つ目"));
    await advance(300);
    setVisibility("hidden");
    await flush();
    const whileHidden = [studio.audioStops(), studio.finishedTexts()];
    setVisibility("visible");
    await advance(3000);
    expect([whileHidden, studio.finishedTexts()]).toEqual([[1, []], ["二つ目"]]);
  });

  it("ページが非表示の間に届いたセリフは、表示に戻るまで再生されない", async () => {
    const { studio, api, advance } = await boot({ presence: AUTO });
    setVisibility("hidden");
    api.emit.push(studio.payloadOf("非表示の間の知らせ"));
    await flush();
    const whileHidden = studio.startedTexts();
    setVisibility("visible");
    await advance(3000);
    expect([whileHidden, studio.finishedTexts()]).toEqual([[], ["非表示の間の知らせ"]]);
  });

  it("ページが見えない間は天気を取らず、見えるようになると取る", async () => {
    const { api, timers } = await boot({ presence: HIDDEN });
    api.emit.presence(MANUAL);
    await flush();
    setVisibility("hidden");
    const timersWhilePageHidden = timers.size();
    setVisibility("visible");
    await flush();
    expect([timersWhilePageHidden, timers.size(), api.weather.calls.length]).toEqual([0, 1, 1]);
  });
});

describe("renderer の組み立て: セリフの順序と状態", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("挨拶の応答が返る前にクリックで割り込んでも、挨拶は失われず、呼びかけのセリフの後に出る", async () => {
    const { studio, api, advance, clickCanvas } = await boot({ presence: AUTO });
    const pending = gate();
    api.gates.set("greeting", pending.promise);
    api.emit.presence(MANUAL);
    clickCanvas();
    await advance(500);
    pending.open();
    await advance(4000);
    expect(studio.finishedTexts()).toEqual([FIXED_LINES["tap-1"].text, FIXED_LINES["greet-morning"].text]);
  });

  it("利用者起点のセリフを続けて要求すると、取得中に押しのけられたセリフは後から流れず、後の 1 つだけが再生される", async () => {
    stubViewport(WIDE_WIDTH);
    const news = (id: string): NewsItem => ({
      id,
      source: "rss",
      title: id,
      summary: null,
      url: null,
      tag: "tag",
      publishedAt: AT,
      reactionText: null,
    });
    const { studio, api, advance } = await boot({ store: { ...EMPTY_STORE, news: [news("a"), news("b")] }, presence: MANUAL });
    await advance(3000);
    const pending = gate();
    api.gates.set("news-reaction", pending.promise);
    await reopenNews();
    const rowOf = (title: string): HTMLElement | undefined =>
      Array.from(document.querySelectorAll<HTMLElement>('[name="news-item"]')).find((row) => row.querySelector(".news-title")?.textContent === title);
    rowOf("a")?.click();
    click(UI_MARKS.newsReact);
    rowOf("b")?.click();
    click(UI_MARKS.newsReact);
    pending.open();
    await advance(6000);
    expect(studio.finishedTexts().filter((line) => line.startsWith("news-"))).toEqual(["news-b"]);
  });

  it("セリフを要求した時点から再生が終わるまで描画の負荷は active で、終わると idle に戻る", async () => {
    const { api, advance, clickCanvas, loads } = await boot({ presence: MANUAL });
    await advance(3000);
    const pending = gate();
    api.gates.set("tap", pending.promise);
    clickCanvas();
    await advance(300);
    const tapRequested = api.requests.some((trigger) => trigger.kind === "tap");
    const loadWhilePending = loads.at(-1);
    pending.open();
    await advance(3000);
    expect([tapRequested, loadWhilePending, loads.at(-1)]).toEqual([true, "active", "idle"]);
  });

  it("bootStage が失敗で終わらず例外で落ちても、HUD だけで続ける", async () => {
    await boot({ bootStage: () => Promise.reject(new Error("WebGL2 を作れない")) });
    expect([text("bubble"), marks().includes("launcher-handle")]).toEqual([UI_MESSAGES.sceneFailed, true]);
  });
});

const HOME_AND_C2 = storeWith({ chats: [chat("home", true), chat("c2", false)] });

describe("renderer の組み立て: パネルの開閉と接続", () => {
  it("th-panel-state: 未接続になると chat・tasks・notices のパネルは閉じ、todo のパネルは開いたまま", async () => {
    const openers: readonly (readonly [PanelId, string])[] = [
      ["chat", "launcher:chat"],
      ["tasks", "launcher:tasks"],
      ["notices", "launcher:notices"],
      ["todo", UI_MARKS.todoButton],
    ];
    const afterDisconnect: (PanelId | null)[] = [];
    for (const [panel, opener] of openers) {
      const { api } = await boot({ store: ORCA_STORE, link: "connected" });
      click(opener);
      await flush();
      api.emit.link("disconnected");
      afterDisconnect.push(openedTitle() === LAUNCHER_ITEMS[panel].title ? panel : null);
    }
    expect(afterDisconnect).toEqual([null, null, null, "todo"]);
  });

  it("th-boot-todo-link: 接続の状態が変わると、開いている todo のパネルの送信のボタンが接続の状態に合う。パネルは開いたまま", async () => {
    const store = { ...EMPTY_STORE, todos: [todoItem("t1", "牛乳")] };
    const { api } = await boot({ store, link: "disconnected" });
    click(UI_MARKS.todoButton);
    await flush();
    const sendButtons = (): number => countOf("todo-send");
    const initial = sendButtons();
    api.emit.link("connected");
    const connected = sendButtons();
    api.emit.link("disconnected");
    expect({ initial, connected, disconnected: sendButtons(), opened: openedTitle() }).toEqual({
      initial: 0,
      connected: 1,
      disconnected: 0,
      opened: LAUNCHER_ITEMS.todo.title,
    });
  });
});

describe("renderer の組み立て: 最上部の行", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("th-boot-top-bar: 天気のウィジェットは最上部の行の中に在り、ウィンドウの幅が変わると日付の形が変わる", async () => {
    await boot();
    const inTopBar = document.querySelector(`${selectorOf(UI_MARKS.topBar)} ${selectorOf(UI_MARKS.weatherWidget)}`) !== null;
    const wide = text(UI_MARKS.date);
    vi.stubGlobal("innerWidth", 500);
    window.dispatchEvent(new Event("resize"));
    expect({ inTopBar, wide, narrow: text(UI_MARKS.date) }).toEqual({ inTopBar: true, wide: "2026年12月15日（火）", narrow: "12/15（火）" });
  });

  it("th-boot-todo-panel: Todo のボタンで todo のパネルが開閉し、開いた時に panel-open（todo）のセリフを要求する。質問カードの回答は orcaAnswer を呼び、失敗なら回答済みにならず answerFailed を吹き出しに出す", async () => {
    const { api, advance } = await boot({ store: ORCA_STORE, link: "connected" });
    const openedPanels: (string | null)[] = [];
    click(UI_MARKS.todoButton);
    await flush();
    openedPanels.push(openedTitle() === LAUNCHER_ITEMS.todo.title ? "todo" : null);
    click(UI_MARKS.todoButton);
    await flush();
    openedPanels.push(openedTitle() === LAUNCHER_ITEMS.todo.title ? "todo" : null);
    const answered = (): boolean => document.querySelector('[data-question-id="q1"]')?.getAttribute("data-answered") === "true";
    api.orca.answerReply.current = SEND_FAILED;
    answerQuestionCard();
    await flush();
    await advance(TELL_MS);
    const onFailure = { returned: answered(), bubble: text(UI_MARKS.bubble) };
    api.orca.answerReply.current = SENT;
    answerQuestionCard();
    await flush();
    expect({
      open: openedPanels,
      speech: api.requests.filter((trigger) => trigger.kind === "panel-open"),
      answers: api.orca.answers.length,
      onFailure,
      answeredAfterRetry: answered(),
    }).toEqual({
      open: ["todo", null],
      speech: [{ kind: "panel-open", panel: "todo" }],
      answers: 2,
      onFailure: { returned: false, bubble: UI_MESSAGES.answerFailed },
      answeredAfterRetry: true,
    });
  });

  it("th-boot-todo-panel: チャットのパネルを開いても panel-open（chat）のセリフを要求する", async () => {
    const { api } = await boot({ store: HOME_AND_C2, link: "connected" });
    click("launcher:chat");
    await flush();
    expect(api.requests.filter((trigger) => trigger.kind === "panel-open")).toEqual([{ kind: "panel-open", panel: "chat" }]);
  });
});

const stubMedia = (initialWidth: number, followInnerWidth: boolean) => {
  const state = { width: initialWidth };
  const listeners = new Set<() => void>();
  if (followInnerWidth) vi.stubGlobal("innerWidth", initialWidth);
  vi.stubGlobal("matchMedia", (query: string) => {
    const max = Number(/max-width:\s*(\d+)px/.exec(query)?.[1] ?? Number.NaN);
    const min = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? Number.NaN);
    return {
      media: query,
      get matches(): boolean {
        return state.width <= max || state.width >= min;
      },
      addEventListener: (_type: string, listener: () => void): void => {
        listeners.add(listener);
      },
      removeEventListener: (_type: string, listener: () => void): void => {
        listeners.delete(listener);
      },
    };
  });
  return {
    resize: (width: number): void => {
      state.width = width;
      if (followInnerWidth) vi.stubGlobal("innerWidth", width);
      for (const listener of listeners) listener();
    },
    setWidthOnly: (width: number): void => {
      state.width = width;
      if (followInnerWidth) vi.stubGlobal("innerWidth", width);
    },
  };
};

const DEFAULT_WIDTH = 600;

const stubViewport = (initialWidth: number) => stubMedia(initialWidth, true);

const stubNarrowDefault = () => stubMedia(DEFAULT_WIDTH, false);

beforeEach(() => {
  stubNarrowDefault();
});

describe("renderer の組み立て: チャット欄の幅", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("tw-chat-bar-narrow: 接続中、幅 767px ではチャット欄が在り、768px では無く --bar-inset が 0px。境目をまたぐとチャットのパネルが描き直され、幅 1100px 以上の 2 列で送信のフォームが出る", async () => {
    const viewport = stubViewport(767);
    await boot({ store: HOME_AND_C2, link: "connected" });
    const narrowBar = countOf(UI_MARKS.chatBar);
    click("launcher:chat");
    await flush();
    const narrowForm = countOf(UI_MARKS.chatPaneForm);
    viewport.resize(768);
    const boundary = { bar: countOf(UI_MARKS.chatBar), form: countOf(UI_MARKS.chatPaneForm), inset: document.documentElement.style.getPropertyValue("--bar-inset") };
    viewport.resize(WIDE_WIDTH);
    const wide = { bar: countOf(UI_MARKS.chatBar), form: countOf(UI_MARKS.chatPaneForm), inset: document.documentElement.style.getPropertyValue("--bar-inset") };
    viewport.resize(767);
    expect({ narrowBar, narrowForm, boundary, wide, backNarrow: [countOf(UI_MARKS.chatBar), countOf(UI_MARKS.chatPaneForm)] }).toEqual({
      narrowBar: 1,
      narrowForm: 0,
      boundary: { bar: 0, form: 0, inset: "0px" },
      wide: { bar: 0, form: 1, inset: "0px" },
      backNarrow: [1, 0],
    });
  });

  it("tw-chat-bar-narrow: 幅 768px 以上では、チャットのパネルの送信のフォームから orcaSendChat で選んだチャットへ送る", async () => {
    stubViewport(WIDE_WIDTH);
    const { api } = await boot({ store: HOME_AND_C2, link: "connected" });
    click("launcher:chat");
    await flush();
    fill(mark<HTMLInputElement>(UI_MARKS.chatPaneInput), "こんにちは");
    mark(UI_MARKS.chatPaneSend)?.click();
    await flush();
    expect({ calls: api.orca.chats, bar: countOf(UI_MARKS.chatBar) }).toEqual({ calls: [{ chatId: "home", text: "こんにちは" }], bar: 0 });
  });

  it("tw-chat-bar-narrow: 2 ペインで送っている間に幅が 768px 未満になると、同じチャットが送り先のチャット欄は送信中の印つきで押せず、送り終わると押せる形に戻り、書いた本文は残る", async () => {
    const viewport = stubViewport(WIDE_WIDTH);
    const pending = gate();
    const { api } = await boot({ store: HOME_AND_C2, link: "connected" });
    api.gates.set("orca-send-chat", pending.promise);
    const barState = () => ({
      sending: mark(UI_MARKS.chatBar)?.hasAttribute(CHAT_SENDING_ATTRIBUTE),
      input: mark<HTMLInputElement>(UI_MARKS.chatInput)?.disabled,
      send: mark<HTMLButtonElement>(UI_MARKS.chatSend)?.disabled,
      text: mark<HTMLInputElement>(UI_MARKS.chatInput)?.value,
    });
    click("launcher:chat");
    await flush();
    fill(mark<HTMLInputElement>(UI_MARKS.chatPaneInput), "一つ目");
    mark(UI_MARKS.chatPaneSend)?.click();
    viewport.resize(767);
    const whileSending = barState();
    fill(mark<HTMLInputElement>(UI_MARKS.chatInput), "二つ目");
    mark(UI_MARKS.chatSend)?.click();
    pending.open();
    await flush();
    expect({ whileSending, calls: api.orca.chats, after: barState() }).toEqual({
      whileSending: { sending: true, input: true, send: true, text: "" },
      calls: [{ chatId: "home", text: "一つ目" }],
      after: { sending: false, input: false, send: false, text: "二つ目" },
    });
  });

  it("tw-resize-layout-sync: matchMedia の change が遅れても resize イベントで通知パネルが split から stacked へ描き直され、詳細の題が DOM から消える", async () => {
    const viewport = stubViewport(WIDE_WIDTH);
    const withNotice = storeWith({
      notices: [
        { id: "n1", kind: "info", title: "通知 1", body: "本文", itemNumber: null, createdAt: AT, read: true },
      ],
    });
    await boot({ store: withNotice, link: "connected" });
    mark(`${UI_MARKS.paneTabPrefix}notices`)?.click();
    await flush();
    const before = {
      layout: document.querySelector(".split")?.getAttribute("data-layout"),
      titleCount: document.querySelectorAll(".notice-detail-title").length,
    };
    viewport.setWidthOnly(900);
    window.dispatchEvent(new Event("resize"));
    const after = {
      layout: document.querySelector(".split")?.getAttribute("data-layout"),
      titleCount: document.querySelectorAll(".notice-detail-title").length,
    };
    expect({ before, after }).toEqual({
      before: { layout: "split", titleCount: 1 },
      after: { layout: "stacked", titleCount: 0 },
    });
  });
});

describe("renderer の組み立て: 2 ペインのチャットの送信", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const paneInput = (): HTMLInputElement | null => mark<HTMLInputElement>(UI_MARKS.chatPaneInput);
  const paneSend = (): HTMLButtonElement | null => mark<HTMLButtonElement>(UI_MARKS.chatPaneSend);
  const paneState = () => ({
    sending: mark(UI_MARKS.chatPaneForm)?.hasAttribute(CHAT_SENDING_ATTRIBUTE),
    input: paneInput()?.disabled,
    send: paneSend()?.disabled,
    text: paneInput()?.value,
  });

  const sendWhileRedrawn = async (reply: SendReply, pressAgain = false) => {
    stubViewport(WIDE_WIDTH);
    const pending = gate();
    const harness = await boot({ store: HOME_AND_C2, link: "connected" });
    harness.api.gates.set("orca-send-chat", pending.promise);
    harness.api.orca.chatReply.current = reply;
    click("launcher:chat");
    await flush();
    fill(paneInput(), "こんにちは");
    paneInput()?.focus();
    paneSend()?.click();
    harness.api.emit.store(storeWith({ chats: HOME_AND_C2.orca.chats, messages: [{ id: "u1", chatId: "home", role: "user", text: "こんにちは", at: AT }] }));
    const whileSending = paneState();
    if (pressAgain) {
      paneSend()?.click();
      paneInput()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    }
    const callsWhileSending = harness.api.orca.chats.length;
    pending.open();
    await flush();
    return { harness, whileSending, callsWhileSending };
  };

  it("th-split-chat: 送っている間に保存データが変わってパネルが描き直されても、送信のフォームは押せないままで、成功すると入力が空の押せる形に戻り、入力にフォーカスが戻る", async () => {
    const { harness, whileSending } = await sendWhileRedrawn(SENT);
    expect({ whileSending, after: paneState(), focused: document.activeElement === paneInput(), calls: harness.api.orca.chats }).toEqual({
      whileSending: { sending: true, input: true, send: true, text: "こんにちは" },
      after: { sending: false, input: false, send: false, text: "" },
      focused: true,
      calls: [{ chatId: "home", text: "こんにちは" }],
    });
  });

  it("th-split-chat: 送っている間に描き直されたフォームで送信のボタンと Enter をもう一度押しても、orcaSendChat は 1 回だけ", async () => {
    const { harness, callsWhileSending } = await sendWhileRedrawn(SENT, true);
    expect({ callsWhileSending, calls: harness.api.orca.chats.length }).toEqual({ callsWhileSending: 1, calls: 1 });
  });

  it("th-split-chat: 送っている間にパネルが描き直された後に送信が失敗すると、本文が残った押せる形に戻り、吹き出しに chatSendFailed が出る", async () => {
    const { harness, whileSending } = await sendWhileRedrawn(SEND_FAILED);
    await harness.advance(TELL_MS);
    expect({ whileSending: whileSending.sending, after: paneState(), bubble: text(UI_MARKS.bubble) }).toEqual({
      whileSending: true,
      after: { sending: false, input: false, send: false, text: "こんにちは" },
      bubble: UI_MESSAGES.chatSendFailed,
    });
  });
});

describe("renderer の組み立て: チャット欄", () => {
  beforeEach(() => {
    stubViewport(767);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const typeAndSend = (text: string): void => {
    fill(mark<HTMLInputElement>(UI_MARKS.chatInput), text);
    mark(UI_MARKS.chatSend)?.click();
  };

  it("th-boot-chat-send: チャット欄の送信は orcaSendChat を呼び、失敗（orca-send-failed）の時は吹き出しに chatSendFailed を出し、本文は残る", async () => {
    const { api, advance } = await boot({ store: HOME_AND_C2, link: "connected" });
    api.orca.chatReply.current = SEND_FAILED;
    typeAndSend("こんにちは");
    await flush();
    await advance(TELL_MS);
    expect({ calls: api.orca.chats, bubble: text(UI_MARKS.bubble), kept: mark<HTMLInputElement>(UI_MARKS.chatInput)?.value }).toEqual({
      calls: [{ chatId: "home", text: "こんにちは" }],
      bubble: UI_MESSAGES.chatSendFailed,
      kept: "こんにちは",
    });
  });

  it("th-boot-chat-send: 送信に成功すると、入力は空になり、吹き出しには何も出ない", async () => {
    const { api, advance } = await boot({ store: HOME_AND_C2, link: "connected" });
    typeAndSend("こんにちは");
    await flush();
    await advance(TELL_MS);
    expect({ calls: api.orca.chats.length, bubble: text(UI_MARKS.bubble), input: mark<HTMLInputElement>(UI_MARKS.chatInput)?.value }).toEqual({
      calls: 1,
      bubble: "",
      input: "",
    });
  });

  it("th-boot-chat-send: 送信の処理が例外で終わっても、吹き出しに chatSendFailed が出て、本文は残る", async () => {
    const { api, advance } = await boot({ store: HOME_AND_C2, link: "connected" });
    vi.spyOn(api.api, "orcaSendChat").mockRejectedValue(new Error("ipc"));
    typeAndSend("こんにちは");
    await flush();
    await advance(TELL_MS);
    expect([text(UI_MARKS.bubble), mark<HTMLInputElement>(UI_MARKS.chatInput)?.value]).toEqual([UI_MESSAGES.chatSendFailed, "こんにちは"]);
  });

  it("th-boot-chat-bar: 接続中だけチャット欄が在り、送り先を示すボタンを押すとチャットのパネルが開く（開いていれば開いたまま）", async () => {
    const { api } = await boot({ store: HOME_AND_C2, link: "disconnected" });
    const whenDisconnected = countOf(UI_MARKS.chatBar);
    api.emit.link("connected");
    const whenConnected = countOf(UI_MARKS.chatBar);
    click(UI_MARKS.chatTarget);
    await flush();
    const afterFirst = openedTitle();
    click(UI_MARKS.chatTarget);
    await flush();
    expect({ whenDisconnected, whenConnected, afterFirst, afterSecond: openedTitle() }).toEqual({
      whenDisconnected: 0,
      whenConnected: 1,
      afterFirst: LAUNCHER_ITEMS.chat.title,
      afterSecond: LAUNCHER_ITEMS.chat.title,
    });
  });

  it("th-boot-watch: チャットのパネルでチャットを選ぶと sendWatch へその id を渡し、パネルを閉じると null を渡す。チャット欄の送り先は選んだチャットになる", async () => {
    const { api } = await boot({ store: HOME_AND_C2, link: "connected" });
    click("launcher:chat");
    await flush();
    document.querySelector<HTMLElement>('[name="chat-select"][data-chat-id="c2"]')?.click();
    click(UI_MARKS.panelClose);
    await flush();
    const target = mark(UI_MARKS.chatTarget)?.getAttribute("data-chat-id");
    expect({ watched: api.orca.watching, target }).toEqual({ watched: ["c2", null], target: "c2" });
  });

  it("th-boot-watch: 選んだチャットのままチャットのパネルを開き直すと、そのチャットを sendWatch へ渡し直し、別のパネルへ切り替えると null を渡す", async () => {
    const { api } = await boot({ store: HOME_AND_C2, link: "connected" });
    click("launcher:chat");
    await flush();
    document.querySelector<HTMLElement>('[name="chat-select"][data-chat-id="c2"]')?.click();
    click(UI_MARKS.panelClose);
    click("launcher:chat");
    await flush();
    click("launcher:tasks");
    await flush();
    expect(api.orca.watching).toEqual(["c2", null, "c2", null]);
  });

  it("th-boot-watch: 同じチャットを選び直しても、sendWatch へ同じ値を重ねて渡さない", async () => {
    const { api } = await boot({ store: HOME_AND_C2, link: "connected" });
    const select = (): void => document.querySelector<HTMLElement>('[name="chat-select"][data-chat-id="c2"]')?.click();
    click("launcher:chat");
    await flush();
    select();
    await flush();
    select();
    await flush();
    expect(api.orca.watching).toEqual(["c2"]);
  });

  it("th-boot-watch: 未接続になると、選んだチャットを外して sendWatch へ null を渡し、チャット欄の送り先はホームチャットに戻る", async () => {
    const { api } = await boot({ store: HOME_AND_C2, link: "connected" });
    click("launcher:chat");
    await flush();
    document.querySelector<HTMLElement>('[name="chat-select"][data-chat-id="c2"]')?.click();
    api.emit.link("disconnected");
    api.emit.link("connected");
    expect({ watched: api.orca.watching, target: mark(UI_MARKS.chatTarget)?.getAttribute("data-chat-id") }).toEqual({
      watched: ["c2", null],
      target: "home",
    });
  });
});

describe("renderer の組み立て: 二重の送信", () => {
  const TWO_TODOS = { ...EMPTY_STORE, todos: [todoItem("t1", "牛乳"), todoItem("t2", "卵")] };

  it("th-boot-todo-send: Todo の送信は、結果が返るまで同じ Todo の送信を受け付けない（パネルを描き直しても）。ほかの Todo は送れ、結果が返れば同じ Todo をまた送れる", async () => {
    const pending = gate();
    const { api } = await boot({ store: TWO_TODOS, link: "connected" });
    api.gates.set("orca-send-todo", pending.promise);
    click(UI_MARKS.todoButton);
    await flush();
    const sendOf = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-todo-id="${id}"] ${selectorOf("todo-send")}`);
    sendOf("t1")?.click();
    api.emit.store({ ...TWO_TODOS, todos: [...TWO_TODOS.todos] });
    sendOf("t1")?.click();
    sendOf("t2")?.click();
    const whilePending = api.orca.todos.map((request) => request.todoId);
    pending.open();
    await flush();
    sendOf("t1")?.click();
    await flush();
    expect({ whilePending, total: api.orca.todos.map((request) => request.todoId) }).toEqual({
      whilePending: ["t1", "t2"],
      total: ["t1", "t2", "t1"],
    });
  });

  it("th-boot-todo-send: Todo の送信が失敗（orca-send-failed）しても、例外でも、吹き出しに todoSendFailed が出る", async () => {
    const { api, advance } = await boot({ store: TWO_TODOS, link: "connected" });
    click(UI_MARKS.todoButton);
    await flush();
    api.orca.todoReply.current = SEND_FAILED;
    document.querySelector<HTMLElement>(`[data-todo-id="t1"] ${selectorOf("todo-send")}`)?.click();
    await flush();
    await advance(TELL_MS);
    const afterFailure = text(UI_MARKS.bubble);
    vi.spyOn(api.api, "orcaSendTodo").mockRejectedValue(new Error("ipc"));
    document.querySelector<HTMLElement>(`[data-todo-id="t2"] ${selectorOf("todo-send")}`)?.click();
    await flush();
    await advance(TELL_MS);
    expect([afterFailure, text(UI_MARKS.bubble)]).toEqual([UI_MESSAGES.todoSendFailed, UI_MESSAGES.todoSendFailed]);
  });

  it("th-boot-answer-once: 質問への回答は、結果が返るまで同じ質問の回答を受け付けない（カードが作り直されても）。結果が返った後は、成功なら回答済みのまま", async () => {
    const pending = gate();
    const { api } = await boot({ store: ORCA_STORE, link: "connected" });
    api.gates.set("orca-answer", pending.promise);
    answerQuestionCard();
    api.emit.link("disconnected");
    api.emit.link("connected");
    answerQuestionCard();
    const whilePending = api.orca.answers.length;
    pending.open();
    await flush();
    expect({
      whilePending,
      total: api.orca.answers.length,
      answered: document.querySelector('[data-question-id="q1"]')?.getAttribute("data-answered"),
    }).toEqual({ whilePending: 1, total: 1, answered: "true" });
  });
});

describe("renderer の組み立て: 保存の失敗", () => {
  const addSchedule = async (code: StoreFailure | RelayFailure) => {
    const harness = await boot();
    harness.api.mutateReply.current = () => ({ ok: false, code });
    click("launcher:schedule");
    await flush();
    const title = field("title");
    if (title !== null) title.value = "会議";
    document.querySelector<HTMLElement>('[name="add"]')?.click();
    await flush();
    return harness;
  };

  it("予定の追加が store-io で失敗すると、吹き出しに保存できなかった旨が出る", async () => {
    const { api, advance } = await addSchedule("store-io");
    await advance(TELL_MS);
    expect([api.mutations.map((mutation) => mutation.op), text("bubble")]).toEqual([["schedule.add"], "保存できませんでした。"]);
  });

  it("予定の追加がほかの失敗コード（store-limit-exceeded）で失敗した時は、吹き出しに出さない", async () => {
    const { advance } = await addSchedule("store-limit-exceeded");
    await advance(TELL_MS);
    expect(text("bubble")).toBe("panel-open");
  });

  it("ステージの起動を待っている間に予定の追加が store-io で失敗しても、吹き出しに保存できなかった旨がすぐ出る", async () => {
    const stageReady = gate();
    const { api, booted } = launch({ stageGate: stageReady.promise });
    api.mutateReply.current = () => ({ ok: false, code: "store-io" });
    await flush();
    click("launcher:schedule");
    await flush();
    const title = field("title");
    if (title !== null) title.value = "会議";
    document.querySelector<HTMLElement>('[name="add"]')?.click();
    await flush();
    const whileWaiting = text("bubble");
    stageReady.open();
    await booted;
    expect([api.mutations.map((mutation) => mutation.op), whileWaiting]).toEqual([["schedule.add"], "保存できませんでした。"]);
  });
});

describe("renderer の組み立て: 「Orca を開く」", () => {
  it("開く操作が orca-app-missing を返すと、吹き出しに見つからなかった旨が出る。成功した時は出ない", async () => {
    const { platform, advance } = await boot({ store: ORCA_STORE, link: "connected" });
    click("orca-open-button");
    await flush();
    await advance(TELL_MS);
    const afterSuccess = text("bubble");
    platform.orcaOpenReply.current = { ok: false, code: "orca-app-missing" };
    click("orca-open-button");
    await flush();
    await advance(TELL_MS);
    expect([afterSuccess, text("bubble")]).toEqual(["", "Orca.app が見つかりませんでした。設定でパスを確かめてください。"]);
  });
});

describe("renderer の組み立て: セリフの再生中の失敗の知らせ", () => {
  type Harness = Awaited<ReturnType<typeof boot>>;

  const FAILURES = [
    {
      name: "保存の失敗（store-io）",
      message: "保存できませんでした。",
      ready: async (): Promise<Harness> => {
        const harness = await boot();
        click("launcher:schedule");
        await flush();
        await harness.advance(TELL_MS);
        return harness;
      },
      fail: async ({ api }: Harness): Promise<void> => {
        api.mutateReply.current = () => ({ ok: false, code: "store-io" });
        const title = field("title");
        if (title !== null) title.value = "会議";
        document.querySelector<HTMLElement>('[name="add"]')?.click();
        await flush();
      },
    },
    {
      name: "Orca.app が見つからない（orca-app-missing）",
      message: "Orca.app が見つかりませんでした。設定でパスを確かめてください。",
      ready: (): Promise<Harness> => boot({ store: ORCA_STORE, link: "connected" }),
      fail: async ({ platform }: Harness): Promise<void> => {
        platform.orcaOpenReply.current = { ok: false, code: "orca-app-missing" };
        click("orca-open-button");
        await flush();
      },
    },
  ];

  it.each(FAILURES)(
    "$name: セリフの再生中に起きても、次の tick で失敗の文言の先頭から出て、文字送りが終わると全文が残る",
    async ({ message, ready, fail }) => {
      const harness = await ready();
      harness.api.emit.push(harness.studio.payloadOf("お知らせです"));
      await harness.advance(300);
      await fail(harness);
      await harness.advance(STEP_MS);
      const afterTick = text("bubble") ?? "";
      await harness.advance(TELL_MS);
      expect([afterTick !== "" && message.startsWith(afterTick), text("bubble")]).toEqual([true, message]);
    },
  );
});

describe("renderer の組み立て: 通知のパネルの既読", () => {
  const readAllCount = (mutations: readonly StoreMutation[]): number =>
    mutations.filter((mutation) => mutation.op === "notice.read-all").length;

  it("ランチャーから通知のパネルを開くと、未読があれば notice.read-all を 1 回だけ渡し、未読が無ければ渡さない", async () => {
    const unread = await boot({ store: storeWith({ notices: [notice("n1", false), notice("n2", true)] }), link: "connected" });
    click("launcher:notices");
    await flush();
    const whenUnread = readAllCount(unread.api.mutations);
    const allRead = await boot({ store: storeWith({ notices: [notice("n1", true)] }), link: "connected" });
    click("launcher:notices");
    await flush();
    expect([whenUnread, readAllCount(allRead.api.mutations)]).toEqual([1, 0]);
  });

  it("通知のパネルを開いたまま非表示になった後に届いた未読の通知は、既読にならない", async () => {
    const { api } = await boot({ link: "connected", presence: MANUAL });
    click("launcher:notices");
    await flush();
    api.emit.presence(HIDDEN);
    api.emit.store(storeWith({ notices: [notice("n1", false)] }));
    await flush();
    expect(readAllCount(api.mutations)).toBe(0);
  });
});

describe("renderer の組み立て: 開いているパネルの描き直し", () => {
  const CHAT_STORE = storeWith({ chats: [chat("c1", true), chat("c2", false)], messages: [] });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("入力欄の書きかけは、保存データの変化でパネルを描き直しても、値・選択・フォーカスが残る", async () => {
    const { api } = await boot({ store: CHAT_STORE, link: "connected" });
    click(UI_MARKS.todoButton);
    await flush();
    const before = field("title");
    before?.focus();
    if (before !== null) before.value = "書きかけ";
    before?.setSelectionRange(1, 2);
    api.emit.store({ ...CHAT_STORE, todos: [todoItem("t1", "牛乳")] });
    const after = field("title");
    expect([after === before, after?.value, document.activeElement === after, [after?.selectionStart, after?.selectionEnd]]).toEqual([
      false,
      "書きかけ",
      true,
      [1, 2],
    ]);
  });

  it("パネルをスクロールした状態で保存データの変化を受けて描き直しても、スクロール位置が保たれる。別のパネルを開くと先頭から", async () => {
    const { api } = await boot({
      store: storeWith({ chats: CHAT_STORE.orca.chats, messages: [{ id: "m0", chatId: "c1", role: "bot", text: "最初", at: AT }] }),
      link: "connected",
    });
    const body = (): HTMLElement | null => document.querySelector<HTMLElement>(".panel-body");
    const messages = (): HTMLElement | null => document.querySelector<HTMLElement>(".chat-messages");
    click("launcher:chat");
    await flush();
    const bodyBefore = body();
    if (bodyBefore !== null) bodyBefore.scrollTop = 120;
    const messagesBefore = messages();
    if (messagesBefore !== null) messagesBefore.scrollTop = 45;
    api.emit.store(storeWith({ chats: CHAT_STORE.orca.chats, messages: [{ id: "m1", chatId: "c1", role: "bot", text: "返信", at: AT }] }));
    const redrawn = body() !== bodyBefore;
    const afterRedraw = [body()?.scrollTop, messages()?.scrollTop];
    click("launcher:tasks");
    await flush();
    expect([redrawn, afterRedraw, body()?.scrollTop]).toEqual([true, [120, 45], 0]);
  });

  it("チャットを選ぶと、選んだチャットの会話でパネルが描き直される", async () => {
    const store = storeWith({
      chats: [chat("c1", true), chat("c2", false)],
      messages: [
        { id: "m1", chatId: "c1", role: "bot", text: "一番目の会話", at: AT },
        { id: "m2", chatId: "c2", role: "bot", text: "二番目の会話", at: AT },
      ],
    });
    await boot({ store, link: "connected" });
    click("launcher:chat");
    await flush();
    document.querySelector<HTMLElement>('[name="chat-select"][data-chat-id="c2"]')?.click();
    expect(Array.from(document.querySelectorAll(".chat-message-text"), (element) => element.textContent)).toEqual(["二番目の会話"]);
  });

  it("チャットを選んでも、パネルのスクロール位置は残り、チャット欄の送り先は選んだチャットになる", async () => {
    stubViewport(767);
    await boot({ store: CHAT_STORE, link: "connected" });
    click("launcher:chat");
    await flush();
    const body = document.querySelector<HTMLElement>(".panel-body");
    if (body !== null) body.scrollTop = 120;
    document.querySelector<HTMLElement>('[name="chat-select"][data-chat-id="c2"]')?.click();
    expect([
      document.querySelector<HTMLElement>(".panel-body")?.scrollTop,
      mark(UI_MARKS.chatTarget)?.getAttribute("data-chat-id"),
    ]).toEqual([120, "c2"]);
  });

  describe("IME の変換中", () => {
    const reply = (title: string): StoreData => ({ ...CHAT_STORE, todos: [todoItem(title, title)] });

    const watchPanelDraws = (): { readonly count: () => number; readonly stop: () => void } => {
      const drawn = { count: 0 };
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof HTMLElement && node.getAttribute(UI_ATTRIBUTE) === UI_MARKS.panel) drawn.count += 1;
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      return { count: () => drawn.count, stop: () => observer.disconnect() };
    };

    const compose = (target: HTMLElement | null, phase: "compositionstart" | "compositionend"): void => {
      target?.dispatchEvent(new Event(phase, { bubbles: true }));
    };

    it("入力欄が変換中の間は、保存データが変わってもパネルを描き直さず、変換が終わった後に、最後の保存データで 1 回だけ描き直す", async () => {
      const { api } = await boot({ store: CHAT_STORE, link: "connected" });
      click(UI_MARKS.todoButton);
      await flush();
      const input = field("title");
      const watch = watchPanelDraws();
      compose(input, "compositionstart");
      api.emit.store(reply("一つ目"));
      api.emit.store(reply("二つ目"));
      await flush();
      const whileComposing = [watch.count(), field("title") === input];
      compose(input, "compositionend");
      await flush();
      watch.stop();
      expect([
        whileComposing,
        watch.count(),
        Array.from(document.querySelectorAll(".todo-title"), (element) => element.textContent),
      ]).toEqual([[0, true], 1, ["二つ目"]]);
    });

    it("変換の間に保存データの変化が無ければ、変換が終わってもパネルを描き直さない", async () => {
      await boot({ store: CHAT_STORE, link: "connected" });
      click(UI_MARKS.todoButton);
      await flush();
      const input = field("title");
      const watch = watchPanelDraws();
      compose(input, "compositionstart");
      compose(input, "compositionend");
      await flush();
      watch.stop();
      expect(watch.count()).toBe(0);
    });
  });

  it("設定の保存で MCP の設定が変わったら、描き直す前に MCP の情報を取り直す", async () => {
    const { api } = await boot();
    click("launcher:settings");
    await sleep(20);
    const urlBefore = document.querySelector(".mcp-url")?.textContent ?? null;
    api.mcp.current = { state: "listening", url: "http://127.0.0.1:47822/mcp", token: "token-1" };
    api.emit.store({ ...EMPTY_STORE, settings: { ...EMPTY_STORE.settings, mcp: { enabled: true } } });
    await sleep(20);
    expect([urlBefore, document.querySelector(".mcp-url")?.textContent ?? null, api.calls.mcpInfo]).toEqual([
      "http://127.0.0.1:47821/mcp",
      "http://127.0.0.1:47822/mcp",
      2,
    ]);
  });
});

describe("renderer の組み立て: 描き直しで戻した書きかけ", () => {
  const addButton = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>('[name="add"]');

  it("th-panel-restore: 予定のパネルで描き直しで戻した題は、追加の後に空へ戻り、書きかけが戻らない", async () => {
    const { api } = await boot();
    click("launcher:schedule");
    await flush();
    fill(field("title"), "会議");
    api.emit.store({ ...EMPTY_STORE });
    const restored = field("title")?.value;
    addButton()?.click();
    await flush();
    expect({ restored, afterAdd: field("title")?.value, ops: api.mutations.map((mutation) => mutation.op) }).toEqual({
      restored: "会議",
      afterAdd: "",
      ops: ["schedule.add"],
    });
  });

  it("th-panel-restore: 設定のパネルで戻した文字列・チェック・選択は欄の既定の値ではなく、リセットで元の既定値へ戻る", async () => {
    const { api } = await boot();
    click("launcher:settings");
    await sleep(20);
    const framingOf = (): string | undefined => document.querySelector<HTMLSelectElement>('[name="framing"]')?.value;
    const settingsValues = () => ({
      feed: document.querySelector<HTMLInputElement>('[name="feed-url"]')?.value,
      voice: field("voice-enabled")?.checked,
      framing: framingOf(),
    });
    const defaults = settingsValues();
    fill(document.querySelector<HTMLInputElement>('[name="feed-url"]'), "https://example.com/rss");
    const voice = field("voice-enabled");
    if (voice !== null) voice.checked = !voice.checked;
    const toggled = voice?.checked;
    fill(document.querySelector<HTMLSelectElement>('[name="framing"]'), "chest", "change");
    api.emit.store({ ...EMPTY_STORE });
    const restored = settingsValues();
    document.querySelector<HTMLInputElement>('[name="feed-url"]')?.form?.reset();
    expect({ restored, afterReset: settingsValues() }).toEqual({
      restored: { feed: "https://example.com/rss", voice: toggled, framing: "chest" },
      afterReset: defaults,
    });
  });

  it("th-panel-restore: 予定のパネルで戻した日付と時刻は、追加の後にパネルの既定値（今日・空）へ戻る", async () => {
    const { api } = await boot();
    click("launcher:schedule");
    await flush();
    const defaults = [field("date")?.value, field("time")?.value];
    fill(field("date"), "2026-12-20");
    fill(field("time"), "10:30");
    fill(field("title"), "会議");
    api.emit.store({ ...EMPTY_STORE });
    const restored = [field("date")?.value, field("time")?.value];
    addButton()?.click();
    await flush();
    expect({ restored, afterAdd: [field("date")?.value, field("time")?.value] }).toEqual({
      restored: ["2026-12-20", "10:30"],
      afterAdd: defaults,
    });
  });

  it("th-panel-restore: Todo のパネルで描き直しで戻した題は、input イベントが出て、追加のボタンが直ちに押せる", async () => {
    const { api } = await boot();
    click(UI_MARKS.todoButton);
    await flush();
    fill(field("title"), "牛乳");
    api.emit.store({ ...EMPTY_STORE });
    expect({ title: field("title")?.value, disabled: addButton()?.disabled }).toEqual({ title: "牛乳", disabled: false });
  });

  it("th-panel-restore: Todo のパネルで戻した題とメモは、追加すると空に戻り、追加はまた押せなくなる", async () => {
    const { api } = await boot();
    click(UI_MARKS.todoButton);
    await flush();
    fill(field("title"), "牛乳");
    fill(document.querySelector<HTMLTextAreaElement>('[name="memo"]'), "低脂肪");
    api.emit.store({ ...EMPTY_STORE });
    await flush();
    addButton()?.click();
    await flush();
    expect({
      mutations: api.mutations,
      title: field("title")?.value,
      memo: document.querySelector<HTMLTextAreaElement>('[name="memo"]')?.value,
      disabled: addButton()?.disabled,
    }).toEqual({ mutations: [{ op: "todo.add", title: "牛乳", memo: "低脂肪" }], title: "", memo: "", disabled: true });
  });
});

describe("renderer の組み立て: Irodori-TTS の導入", () => {
  const consentBox = (): HTMLInputElement | null => mark<HTMLInputElement>(UI_MARKS.ttsConsent);
  const startButton = (): HTMLButtonElement | null => mark<HTMLButtonElement>(UI_MARKS.ttsInstallStart);
  const DOWNLOADING: TtsInstallStatus = {
    phase: "downloading-model",
    receivedBytes: 823745648,
    totalBytes: IRODORI_MODEL.bytes,
    failure: null,
    installedPaths: null,
  };

  const openSettings = async () => {
    const harness = await boot();
    click("launcher:settings");
    await sleep(20);
    return harness;
  };

  it("th-boot-tts-install: tts:install-changed の購読は起動の時の 1 回だけで、保存データの変化で設定のパネルを 3 回描き直しても増えない。通知で進み具合だけが変わり、同意は描き直しの後も残り、閉じて開き直すと外れる", async () => {
    const { api } = await openSettings();
    consentBox()?.click();
    for (const framing of ["chest", "waist", "auto"] as const) api.emit.store(withFraming(EMPTY_STORE, framing));
    const consentAfterRedraw = consentBox()?.checked;
    const startDisabledAfterRedraw = startButton()?.disabled;
    click(UI_MARKS.panelClose);
    click("launcher:settings");
    await sleep(20);
    const consentAfterReopen = consentBox()?.checked;
    const voicePath = mark(UI_MARKS.irodoriVoicePath);
    api.emit.tts(DOWNLOADING);
    const progress = text(UI_MARKS.ttsInstallProgress);
    expect({
      subscriptions: api.tts.subscriptions,
      progress,
      consentAfterRedraw,
      startDisabledAfterRedraw,
      consentAfterReopen,
    }).toEqual({
      subscriptions: 1,
      progress: "50% 823.7 / 1647.5 MB",
      consentAfterRedraw: true,
      startDisabledAfterRedraw: false,
      consentAfterReopen: false,
    });
    expect(mark(UI_MARKS.irodoriVoicePath)).toBe(voicePath);
  });

  it("th-boot-tts-install: 設定のパネルが閉じている間の通知は、次に開いた時の導入の欄に反映される", async () => {
    const { api } = await boot();
    api.emit.tts(DOWNLOADING);
    click("launcher:settings");
    await sleep(20);
    expect(text(UI_MARKS.ttsInstallProgress)).toBe("50% 823.7 / 1647.5 MB");
  });

  it("th-boot-tts-install: 起動の時に ttsInstallStatus で読んだ状態が設定のパネルに出る", async () => {
    const { api } = await boot({ ttsInstall: TTS_READY });
    click("launcher:settings");
    await sleep(20);
    expect({ remove: countOf(UI_MARKS.ttsInstallRemove), start: countOf(UI_MARKS.ttsInstallStart), subscriptions: api.tts.subscriptions }).toEqual({
      remove: 1,
      start: 0,
      subscriptions: 1,
    });
  });

  it("th-boot-tts-installed-paths: 設定のパネルを開いている間に導入済みになると、実行ファイルとモデルの欄の placeholder が導入済みのパスになり、削除で消える", async () => {
    const { api } = await openSettings();
    const placeholders = (): readonly (string | null | undefined)[] =>
      [UI_MARKS.irodoriBinaryPath, UI_MARKS.irodoriModelPath].map((name) => mark<HTMLInputElement>(name)?.getAttribute("placeholder"));
    const before = placeholders();
    api.emit.tts(TTS_READY);
    const ready = placeholders();
    api.emit.tts(TTS_ABSENT);
    expect({ before, ready, removed: placeholders() }).toEqual({
      before: [null, null],
      ready: [TTS_READY.installedPaths?.executable, TTS_READY.installedPaths?.modelPath],
      removed: [null, null],
    });
  });

  it("th-boot-tts-engine-switched: 設定のパネルを開いている間に保存データの音声エンジンが irodori に変わると、エンジンの選択は irodori になり、ほかの欄の書きかけは残る", async () => {
    const { api } = await openSettings();
    fill(mark<HTMLSelectElement>(UI_MARKS.ttsEngineSelect), "aivis", "change");
    fill(mark<HTMLInputElement>(UI_MARKS.irodoriVoicePath), "/書きかけ.voice.gguf");
    api.emit.store({ ...EMPTY_STORE, settings: { ...EMPTY_STORE.settings, voice: { ...EMPTY_STORE.settings.voice, engine: "irodori" } } });
    await flush();
    expect({
      engine: mark<HTMLSelectElement>(UI_MARKS.ttsEngineSelect)?.value,
      draft: mark<HTMLInputElement>(UI_MARKS.irodoriVoicePath)?.value,
    }).toEqual({ engine: "irodori", draft: "/書きかけ.voice.gguf" });
  });

  it("th-boot-tts-engine-switched: 音声エンジンが変わらない保存データの変化では、エンジンの選択の書きかけは残る", async () => {
    const { api } = await openSettings();
    fill(mark<HTMLSelectElement>(UI_MARKS.ttsEngineSelect), "irodori", "change");
    api.emit.store(withFraming(EMPTY_STORE, "chest"));
    await flush();
    expect(mark<HTMLSelectElement>(UI_MARKS.ttsEngineSelect)?.value).toBe("irodori");
  });

  it("th-boot-tts-install: 取得・取り消し・削除の操作は、同意の後に ttsInstallStart・ttsInstallCancel・ttsInstallRemove を 1 回ずつ呼ぶ", async () => {
    const { api } = await openSettings();
    startButton()?.click();
    const beforeConsent = api.tts.starts;
    consentBox()?.click();
    startButton()?.click();
    api.emit.tts(DOWNLOADING);
    mark(UI_MARKS.ttsInstallCancel)?.click();
    api.emit.tts(TTS_READY);
    mark(UI_MARKS.ttsInstallRemove)?.click();
    mark(UI_MARKS.ttsInstallRemove)?.click();
    await flush();
    expect({ beforeConsent, starts: api.tts.starts, cancels: api.tts.cancels, removes: api.tts.removes }).toEqual({
      beforeConsent: 0,
      starts: 1,
      cancels: 1,
      removes: 1,
    });
  });
});

describe("renderer の組み立て: 天気の地点", () => {
  const withWeather = (latitude: number, longitude: number, cityLabel: string): StoreData => ({
    ...EMPTY_STORE,
    settings: { ...EMPTY_STORE.settings, weather: { latitude, longitude, cityLabel } },
  });
  const selectedPrefecture = (): string | null =>
    mark<HTMLSelectElement>(UI_MARKS.prefectureSelect)?.selectedOptions[0]?.textContent ?? null;
  const searchPostal = async (postal: string): Promise<void> => {
    fill(mark<HTMLInputElement>(UI_MARKS.postalInput), postal);
    mark<HTMLInputElement>(UI_MARKS.postalInput)?.form?.requestSubmit();
    await flush();
  };

  it("th-boot-place-redraw: 北海道を選んだ後に郵便番号で別の地点を保存すると、描き直したプルダウンは先頭を表す。郵便番号の欄の Enter は検索を 1 回呼ぶだけで、settings.update を出さない", async () => {
    const { api } = await boot();
    click("launcher:settings");
    await sleep(20);
    const hokkaido = PREFECTURES.find((prefecture) => prefecture.name === "北海道");
    fill(mark<HTMLSelectElement>(UI_MARKS.prefectureSelect), hokkaido?.code ?? "", "change");
    api.emit.store(withWeather(hokkaido?.latitude ?? 0, hokkaido?.longitude ?? 0, "北海道"));
    const selectedOnHokkaido = selectedPrefecture();
    const updatesBefore = settingsUpdates(api.mutations).length;

    await searchPostal("1000001");
    const lookups = api.postal.lookups.length;
    const savesOnEnter = settingsUpdates(api.mutations).length - updatesBefore;

    api.postal.reply.current = { ok: true, value: [{ prefecture: "東京都", label: "千代田区千代田", latitude: 35.69, longitude: 139.75 }] };
    await searchPostal("1000001");
    api.emit.store(withWeather(35.69, 139.75, "千代田区千代田"));
    expect({ selectedOnHokkaido, selectedAfterSave: selectedPrefecture(), lookups, savesOnEnter }).toEqual({
      selectedOnHokkaido: "北海道",
      selectedAfterSave: UI_MESSAGES.prefectureNone,
      lookups: 1,
      savesOnEnter: 0,
    });
  });

  it("th-boot-place-redraw: 郵便番号の検索で 1 件の候補が返ると、その地点で settings.update を 1 回出す", async () => {
    const { api } = await boot();
    click("launcher:settings");
    await sleep(20);
    api.postal.reply.current = { ok: true, value: [{ prefecture: "東京都", label: "千代田区千代田", latitude: 35.69, longitude: 139.75 }] };
    await searchPostal("100-0001");
    expect({ lookups: api.postal.lookups, saved: settingsUpdates(api.mutations).map((mutation) => mutation.op === "settings.update" && mutation.settings.weather) }).toEqual({
      lookups: [{ postal: "1000001" }],
      saved: [{ latitude: 35.69, longitude: 139.75, cityLabel: "千代田区千代田" }],
    });
  });

  const KIZU_NARA: readonly PlaceCandidate[] = [
    { prefecture: "京都府", label: "木津川市", latitude: 34.74, longitude: 135.85 },
    { prefecture: "奈良県", label: "奈良市", latitude: 34.7, longitude: 135.8 },
  ];
  const KIZU_NARA_LABELS = ["京都府木津川市", "奈良県奈良市"];
  const NARA = { latitude: 34.7, longitude: 135.8, cityLabel: "奈良市" };
  const candidateButtons = (): readonly HTMLButtonElement[] =>
    Array.from(document.querySelectorAll<HTMLButtonElement>(`${selectorOf(UI_MARKS.postalCandidates)} button`));
  const candidateTexts = (): readonly (string | null)[] => candidateButtons().map((button) => button.textContent);
  const searchDisabled = (): boolean | undefined => mark<HTMLButtonElement>(UI_MARKS.postalSearch)?.disabled;
  const synced = (): StoreData => storeWith({ items: [item(1, "実装")] });
  const openSettings = async () => {
    const harness = await boot();
    click("launcher:settings");
    await sleep(20);
    return harness;
  };

  it("th-boot-postal-keep: 候補が 2 件出た後に保存データが変わっても、候補の一覧は 2 件のまま残る。候補を選ぶと、選んだ地点で settings.update を 1 回出し、一覧は消える", async () => {
    const { api } = await openSettings();
    api.postal.reply.current = { ok: true, value: KIZU_NARA };
    await searchPostal("6190001");
    const before = candidateTexts();
    api.emit.store(synced());
    api.emit.store(withFraming(synced(), "chest"));
    const after = candidateTexts();
    candidateButtons()[1]?.click();
    await flush();
    expect({
      before,
      after,
      saved: settingsUpdates(api.mutations).map((mutation) => mutation.op === "settings.update" && mutation.settings),
      afterPick: candidateTexts(),
    }).toEqual({
      before: KIZU_NARA_LABELS,
      after: KIZU_NARA_LABELS,
      saved: [{ ...EMPTY_STORE.settings, display: { ...EMPTY_STORE.settings.display, framing: "chest" }, weather: NARA }],
      afterPick: [],
    });
  });

  it("th-boot-postal-keep: 検索が失敗した後に保存データが変わっても、postal-status の文は残る", async () => {
    const { api } = await openSettings();
    api.postal.reply.current = { ok: false, code: "postal-network" };
    await searchPostal("1000001");
    const failed = text(UI_MARKS.postalStatus);
    api.emit.store(synced());
    expect({ failed, afterSync: text(UI_MARKS.postalStatus), candidates: candidateTexts() }).toEqual({
      failed: UI_MESSAGES.postalFailed,
      afterSync: UI_MESSAGES.postalFailed,
      candidates: [],
    });
  });

  it("th-boot-postal-keep: 設定のパネルを閉じて開き直すと、候補の一覧も postal-status の文も消える", async () => {
    const { api } = await openSettings();
    api.postal.reply.current = { ok: true, value: KIZU_NARA };
    await searchPostal("6190001");
    const before = candidateTexts();
    click(UI_MARKS.panelClose);
    click("launcher:settings");
    await sleep(20);
    expect({ before, candidates: candidateTexts(), status: text(UI_MARKS.postalStatus), disabled: searchDisabled() }).toEqual({
      before: KIZU_NARA_LABELS,
      candidates: [],
      status: "",
      disabled: false,
    });
  });

  it.each([
    { name: "候補", reply: { ok: true, value: KIZU_NARA } as const, status: "", candidates: KIZU_NARA_LABELS },
    { name: "失敗", reply: { ok: false, code: "postal-timeout" } as const, status: UI_MESSAGES.postalFailed, candidates: [] },
  ])(
    "th-boot-postal-keep: 検索中に保存データが変わっても、検索中の表示と押せない検索のボタンは保たれ、結果（$name）は描き直した後の画面に出る",
    async ({ reply, status, candidates }) => {
      const pending = gate();
      const { api } = await openSettings();
      api.gates.set("place-lookup-postal", pending.promise);
      api.postal.reply.current = reply;
      fill(mark<HTMLInputElement>(UI_MARKS.postalInput), "6190001");
      mark<HTMLInputElement>(UI_MARKS.postalInput)?.form?.requestSubmit();
      await flush();
      api.emit.store(synced());
      const during = { status: text(UI_MARKS.postalStatus), disabled: searchDisabled(), candidates: candidateTexts() };
      pending.open();
      await flush();
      expect({ during, after: { status: text(UI_MARKS.postalStatus), disabled: searchDisabled(), candidates: candidateTexts() } }).toEqual({
        during: { status: UI_MESSAGES.postalSearching, disabled: true, candidates: [] },
        after: { status, disabled: false, candidates },
      });
    },
  );

  it("th-boot-postal-keep: 検索中に設定のパネルを開き直すと、古い検索の結果は画面に出ず、1 件の結果でも保存しない", async () => {
    const pending = gate();
    const { api } = await openSettings();
    api.gates.set("place-lookup-postal", pending.promise);
    api.postal.reply.current = { ok: true, value: KIZU_NARA.slice(1) };
    fill(mark<HTMLInputElement>(UI_MARKS.postalInput), "6190001");
    mark<HTMLInputElement>(UI_MARKS.postalInput)?.form?.requestSubmit();
    await flush();
    click(UI_MARKS.panelClose);
    click("launcher:settings");
    await sleep(20);
    pending.open();
    await flush();
    expect({ status: text(UI_MARKS.postalStatus), disabled: searchDisabled(), candidates: candidateTexts(), saves: settingsUpdates(api.mutations).length }).toEqual({
      status: "",
      disabled: false,
      candidates: [],
      saves: 0,
    });
  });

  it("th-boot-postal-keep: 7 桁にならない入力は、外へ問い合わせず postal-invalid の文を出す。検索が例外で終わると、検索できなかった旨の文を出し、検索のボタンを押せる", async () => {
    const { api } = await openSettings();
    await searchPostal("12");
    const invalid = { status: text(UI_MARKS.postalStatus), lookups: api.postal.lookups.length };
    api.postal.broken.current = true;
    await searchPostal("1000001");
    expect({ invalid, thrown: { status: text(UI_MARKS.postalStatus), disabled: searchDisabled(), lookups: api.postal.lookups.length } }).toEqual({
      invalid: { status: UI_MESSAGES.postalInvalid, lookups: 0 },
      thrown: { status: UI_MESSAGES.postalFailed, disabled: false, lookups: 1 },
    });
  });

  it("th-boot-postal-keep: 候補が出ている時に都道府県を選んで保存すると、候補の一覧は消える", async () => {
    const { api } = await openSettings();
    api.postal.reply.current = { ok: true, value: KIZU_NARA };
    await searchPostal("6190001");
    const hokkaido = PREFECTURES.find((prefecture) => prefecture.name === "北海道");
    fill(mark<HTMLSelectElement>(UI_MARKS.prefectureSelect), hokkaido?.code ?? "", "change");
    await flush();
    api.emit.store(withWeather(hokkaido?.latitude ?? 0, hokkaido?.longitude ?? 0, "北海道"));
    expect({ candidates: candidateTexts(), saves: settingsUpdates(api.mutations).length }).toEqual({ candidates: [], saves: 1 });
  });
});

const withVoice = (store: StoreData, voice: Partial<StoreData["settings"]["voice"]>): StoreData => ({
  ...store,
  settings: { ...store.settings, voice: { ...store.settings.voice, ...voice } },
});

const settingsTab = (tab: string): string => `${UI_MARKS.settingsTabPrefix}${tab}`;

const selectedSettingsTab = (): string | null =>
  document.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute(UI_ATTRIBUTE) ?? null;

const hiddenOf = (element: Element | null | undefined): boolean | null => (element === null || element === undefined ? null : element.hasAttribute("hidden"));

const lastSettings = (mutations: readonly StoreMutation[]) => {
  const last = settingsUpdates(mutations).at(-1);
  return last?.op === "settings.update" ? last.settings : null;
};

describe("renderer の組み立て: 読み上げのボタン", () => {
  it("th-boot-voice-toggle: 読み上げのボタンは保存データの voice.enabled を出し、押すと voice.enabled だけを反転した settings.update を送る。未接続でも在る", async () => {
    const { api } = await boot({ store: EMPTY_STORE, link: "disconnected" });
    const button = (): HTMLElement | null => mark(UI_MARKS.voiceToggle);
    const initial = [button()?.getAttribute("aria-pressed"), button()?.getAttribute("aria-label")];
    click(UI_MARKS.voiceToggle);
    await flush();
    const sent = lastSettings(api.mutations);
    api.emit.store(withVoice(EMPTY_STORE, { enabled: false }));
    expect({
      initial,
      sent,
      after: [button()?.getAttribute("aria-pressed"), button()?.getAttribute("aria-label")],
    }).toEqual({
      initial: ["true", UI_MESSAGES.voiceToggleOn],
      sent: withVoice(EMPTY_STORE, { enabled: false }).settings,
      after: ["false", UI_MESSAGES.voiceToggleOff],
    });
  });

  it("th-boot-voice-off-stops: 読み上げが OFF になると、再生中のセリフを止め、待っていたセリフも流さない。ON のままの変化では止めない", async () => {
    const { studio, api, advance } = await boot({ presence: AUTO });
    api.emit.push(studio.payloadOf("一つ目"));
    api.emit.push(studio.payloadOf("二つ目"));
    await advance(300);
    api.emit.store(withFraming(EMPTY_STORE, "chest"));
    await advance(100);
    const stopsWhileOn = studio.audioStops();
    api.emit.store(withVoice(EMPTY_STORE, { enabled: false }));
    await advance(4000);
    expect({ stopsWhileOn, played: studio.playedTexts() }).toEqual({ stopsWhileOn: 0, played: ["一つ目（中断）"] });
  });

  it("th-boot-voice-stale: 設定のパネルを開いている間に読み上げのボタンで OFF にすると、読み上げを使うのチェックは外れ、試し聞きのボタンは押せなくなる", async () => {
    const { api } = await boot();
    click("launcher:settings");
    await sleep(20);
    click(settingsTab("voice"));
    click(UI_MARKS.voiceToggle);
    await flush();
    api.emit.store(withVoice(EMPTY_STORE, { enabled: false }));
    await flush();
    expect({
      checked: field("voice-enabled")?.checked,
      testDisabled: mark<HTMLButtonElement>(UI_MARKS.ttsTest)?.disabled,
      tab: selectedSettingsTab(),
    }).toEqual({ checked: false, testDisabled: true, tab: settingsTab("voice") });
  });
});

describe("renderer の組み立て: 設定のタブ", () => {
  const openSettings = async () => {
    const harness = await boot();
    click("launcher:settings");
    await sleep(20);
    return harness;
  };

  it("th-boot-settings-tab: 選んだタブは、保存データの変化での描き直しでも、閉じて開き直しても残る。最初は天気のタブ", async () => {
    const { api } = await openSettings();
    const initial = selectedSettingsTab();
    click(settingsTab("mcp"));
    api.emit.store(withFraming(EMPTY_STORE, "chest"));
    await flush();
    const afterRedraw = selectedSettingsTab();
    click(UI_MARKS.panelClose);
    click("launcher:settings");
    await sleep(20);
    expect({
      initial,
      afterRedraw,
      afterReopen: selectedSettingsTab(),
      shown: hiddenOf(mark(`${UI_MARKS.settingsTabpanelPrefix}mcp`)),
      header: document.querySelector(".panel-header")?.contains(mark(UI_MARKS.settingsTabs)),
    }).toEqual({ initial: settingsTab("weather"), afterRedraw: settingsTab("mcp"), afterReopen: settingsTab("mcp"), shown: false, header: true });
  });

  it("th-boot-settings-sync: エンジンの選択の書きかけを irodori にしたまま描き直すと、Irodori-TTS の欄を出したまま、aivis の欄は隠れたまま", async () => {
    const { api } = await openSettings();
    click(settingsTab("voice"));
    fill(mark<HTMLSelectElement>(UI_MARKS.ttsEngineSelect), "irodori", "change");
    api.emit.store(withFraming(EMPTY_STORE, "chest"));
    await flush();
    expect({
      engine: mark<HTMLSelectElement>(UI_MARKS.ttsEngineSelect)?.value,
      irodori: hiddenOf(mark(UI_MARKS.irodoriModelPath)?.closest("label")),
      install: hiddenOf(mark("tts-install")),
      aivis: hiddenOf(field("voice-engine-path")?.closest("label")),
    }).toEqual({ engine: "irodori", irodori: false, install: false, aivis: true });
  });

  it("th-boot-tts-install-tab: 音声のタブ以外を出している間に導入の状態が変わっても、導入の欄は描き直され、エンジンを替えると出る", async () => {
    const { api } = await openSettings();
    click(settingsTab("display"));
    api.emit.tts({ phase: "downloading-model", receivedBytes: 823745648, totalBytes: IRODORI_MODEL.bytes, failure: null, installedPaths: null });
    click(settingsTab("voice"));
    fill(mark<HTMLSelectElement>(UI_MARKS.ttsEngineSelect), "irodori", "change");
    expect({ progress: text(UI_MARKS.ttsInstallProgress), install: hiddenOf(mark("tts-install")) }).toEqual({
      progress: "50% 823.7 / 1647.5 MB",
      install: false,
    });
  });
});

describe("renderer の組み立て: 試し聞き", () => {
  const openVoiceTab = async (options: BootOptions = {}) => {
    const harness = await boot(options);
    click("launcher:settings");
    await sleep(20);
    click(settingsTab("voice"));
    return harness;
  };

  const payloadWith = (voiceStatus: SpeechPayload["voiceStatus"]): SpeechPayload => ({
    utteranceId: "voice-test-1",
    text: "音声のテストです。ちゃんと聞こえていますか？",
    expression: "happy",
    origin: "template",
    wav: null,
    timeline: null,
    voiceStatus,
  });

  it("th-boot-tts-test: 押すと、音声の欄の書きかけを保存データの settings に重ねて保存し、その後に voice-test のセリフを要求して直ちに再生し、使ったエンジンを出す", async () => {
    const { api, studio, advance } = await openVoiceTab({ presence: AUTO });
    fill(mark<HTMLSelectElement>(UI_MARKS.ttsEngineSelect), "irodori", "change");
    fill(mark<HTMLInputElement>(UI_MARKS.irodoriModelPath), "/opt/model.gguf");
    fill(field("orca-app-path"), "/書きかけ/Orca.app");
    const requestsBefore = api.requests.length;
    click(UI_MARKS.ttsTest);
    await sleep(20);
    await advance(200);
    const sent = lastSettings(api.mutations);
    expect({
      sent,
      requests: api.requests.slice(requestsBefore),
      started: studio.startedTexts().at(-1),
      status: text(UI_MARKS.ttsTestStatus),
    }).toEqual({
      sent: withVoice(EMPTY_STORE, { engine: "irodori", irodori: { ...EMPTY_STORE.settings.voice.irodori, modelPath: "/opt/model.gguf" } }).settings,
      requests: [{ kind: "voice-test" }],
      started: "voice-test",
      status: `${UI_MESSAGES.ttsTestPlayed}${UI_MESSAGES.ttsEngineIrodori}`,
    });
  });

  it("th-boot-tts-test: 結果が出るまでは準備中の文を出して押せず、保存データの変化で描き直しても準備中のまま", async () => {
    const { api } = await openVoiceTab();
    const held = gate();
    api.gates.set("voice-test", held.promise);
    click(UI_MARKS.ttsTest);
    await sleep(20);
    api.emit.store(withFraming(EMPTY_STORE, "chest"));
    await sleep(20);
    const whileRunning = { status: text(UI_MARKS.ttsTestStatus), disabled: mark<HTMLButtonElement>(UI_MARKS.ttsTest)?.disabled };
    held.open();
    await sleep(20);
    expect({ whileRunning, after: mark<HTMLButtonElement>(UI_MARKS.ttsTest)?.disabled }).toEqual({
      whileRunning: { status: UI_MESSAGES.ttsTestRunning, disabled: true },
      after: false,
    });
  });

  it.each([
    ["unavailable", async () => ({ ok: true, value: payloadWith("unavailable") }) as const, UI_MESSAGES.ttsTestFailed],
    ["muted", async () => ({ ok: true, value: payloadWith("muted") }) as const, UI_MESSAGES.ttsTestMuted],
    ["中継の失敗", async () => ({ ok: false, code: "relay-unreachable" }) as const, UI_MESSAGES.ttsTestFailed],
    [
      "例外",
      async () => {
        throw new Error("ipc down");
      },
      UI_MESSAGES.ttsTestFailed,
    ],
  ] as const)("th-boot-tts-test: セリフの応答が %s の時は、音声を鳴らさず、状態の欄にその旨を出す", async (_name, reply, status) => {
    const { api, studio } = await openVoiceTab();
    api.speechReply.current = reply;
    const startedBefore = studio.startedTexts().length;
    click(UI_MARKS.ttsTest);
    await sleep(20);
    expect({ status: text(UI_MARKS.ttsTestStatus), started: studio.startedTexts().length - startedBefore }).toEqual({ status, started: 0 });
  });

  it("th-boot-tts-test: 保存に失敗すると、セリフを要求せず、保存できなかった旨を出す", async () => {
    const { api } = await openVoiceTab();
    api.mutateReply.current = () => ({ ok: false, code: "store-limit-exceeded" });
    const requestsBefore = api.requests.length;
    click(UI_MARKS.ttsTest);
    await sleep(20);
    expect({ status: text(UI_MARKS.ttsTestStatus), requests: api.requests.length - requestsBefore }).toEqual({
      status: UI_MESSAGES.ttsTestSaveFailed,
      requests: 0,
    });
  });

  it("th-boot-tts-test: 結果は設定のパネルを閉じて開き直すと消える", async () => {
    await openVoiceTab();
    click(UI_MARKS.ttsTest);
    await sleep(20);
    const shown = text(UI_MARKS.ttsTestStatus);
    click(UI_MARKS.panelClose);
    click("launcher:settings");
    await sleep(20);
    expect({ shown, reopened: text(UI_MARKS.ttsTestStatus) }).toEqual({
      shown: `${UI_MESSAGES.ttsTestPlayed}${UI_MESSAGES.ttsEngineAivis}`,
      reopened: "",
    });
  });
});

describe("renderer の組み立て: 中継サーバーとの接続と起動の 2 段", () => {
  const stageOf = (canvas: HTMLElement): string | null => canvas.getAttribute(STAGE_STATE.attribute);

  it("tw-boot: 登録の時に open を渡す偽の api で起動すると、clientReady を 1 回だけ呼び、描画先は ready。2 回目以降の open では何もしない", async () => {
    const { api, canvas } = await boot();
    const first = { modelList: api.calls.modelList, stage: stageOf(canvas) };
    api.emit.connection("reconnecting");
    api.emit.connection("open");
    await sleep(20);
    expect(api.calls.clientReady).toBe(1);
    expect({ first, modelList: api.calls.modelList }).toEqual({ first: { modelList: 1, stage: STAGE_STATE.ready }, modelList: 1 });
  });

  it("tw-boot: 1 段目を組み終える前に open を受けても、組み終えた時に 2 段目を 1 回だけ走らせる", async () => {
    const snapshot = gate();
    const harness = launch({ connection: "connecting", snapshotGate: snapshot.promise });
    await flush();
    harness.api.emit.connection("open");
    const beforeSnapshot = harness.api.calls.clientReady;
    snapshot.open();
    await harness.booted;
    await sleep(20);
    expect(harness.api.calls.clientReady).toBe(1);
    expect({ beforeSnapshot, stage: stageOf(harness.canvas) }).toEqual({ beforeSnapshot: 0, stage: STAGE_STATE.ready });
  });

  it("tw-boot: 最初の open までは canvas に何も描かず、clientReady を呼ばず、再読込と保存データの変更でもモデルの一覧を取らない。open になると、その時点の保存データのモデルで 1 回だけ起動する", async () => {
    const { api, canvas, bootCalls } = await boot({ connection: "reconnecting" });
    click("launcher:settings");
    await sleep(20);
    click(UI_MARKS.modelReload);
    api.emit.store(withModel(EMPTY_STORE, MINI_REF));
    await sleep(20);
    const beforeOpen = {
      clientReady: api.calls.clientReady,
      modelList: api.calls.modelList,
      bootCalls: bootCalls.length,
      stage: stageOf(canvas),
      bubble: text(UI_MARKS.bubble),
    };
    api.emit.connection("open");
    await sleep(20);
    expect(beforeOpen).toEqual({ clientReady: 0, modelList: 0, bootCalls: 0, stage: null, bubble: "" });
    expect({ clientReady: api.calls.clientReady, modelList: api.calls.modelList, bootCalls, stage: stageOf(canvas) }).toEqual({
      clientReady: 1,
      modelList: 1,
      bootCalls: [MINI_ENTRY.rootUrl],
      stage: STAGE_STATE.ready,
    });
  });

  it("tw-boot: 最初の open の前に開いた設定のパネルは、open で mcpInfo を読み直して描き直す。2 回目以降の open では読み直さない", async () => {
    const { api } = await boot({ connection: "connecting" });
    const mcpUrl = (): string | null => document.querySelector(".mcp-url")?.textContent ?? null;
    click("launcher:settings");
    await sleep(20);
    const before = { url: mcpUrl(), calls: api.calls.mcpInfo };
    api.mcp.current = { state: "listening", url: "http://127.0.0.1:47822/mcp", token: "token-1" };
    api.emit.connection("open");
    await sleep(20);
    const opened = { url: mcpUrl(), calls: api.calls.mcpInfo };
    api.emit.connection("reconnecting");
    api.emit.connection("open");
    await sleep(20);
    expect({ before, opened, reopened: api.calls.mcpInfo }).toEqual({
      before: { url: "http://127.0.0.1:47821/mcp", calls: 1 },
      opened: { url: "http://127.0.0.1:47822/mcp", calls: 2 },
      reopened: 2,
    });
  });

  it("tw-boot: 最初の open の前に開いたニュースのパネルは、open で newsRaw を読み直す", async () => {
    const { api } = await boot({ connection: "connecting" });
    click("launcher:news");
    await sleep(20);
    const before = api.calls.newsRaw;
    api.emit.connection("open");
    await sleep(20);
    expect({ before, after: api.calls.newsRaw }).toEqual({ before: 1, after: 2 });
  });

  it("tw-boot: 最初の open の前に開いていないパネルの情報は、open で読みに行かない", async () => {
    const { api } = await boot({ connection: "connecting" });
    api.emit.connection("open");
    await sleep(20);
    expect({ mcpInfo: api.calls.mcpInfo, newsRaw: api.calls.newsRaw }).toEqual({ mcpInfo: 0, newsRaw: 0 });
  });

  it("tw-boot: connecting の間は手動で表示しても天気を取らず、取得中の表示のまま。最初の open で取ってウィジェットに出す", async () => {
    const { api } = await boot({ connection: "connecting", presence: MANUAL });
    const label = (): string | null => mark(UI_MARKS.weatherWidget)?.getAttribute("aria-label") ?? null;
    await sleep(20);
    const before = { calls: api.weather.calls.length, label: label() };
    api.emit.connection("open");
    await sleep(20);
    expect({ before, calls: api.weather.calls, city: widgetCity() }).toEqual({
      before: { calls: 0, label: UI_MESSAGES.weatherLoading },
      calls: [false],
      city: WEATHER_VIEW.city,
    });
  });

  it("tw-relay-banner: reconnecting の間は relay-banner に relayDisconnected、unauthorized なら relayUnauthorized、open なら relay-banner が無い", async () => {
    const { api } = await boot({ connection: "reconnecting" });
    const banner = (): HTMLElement | null => mark(UI_MARKS.relayBanner);
    expect(banner()?.textContent).toBe(UI_MESSAGES.relayDisconnected);
    api.emit.connection("unauthorized");
    const unauthorized = banner()?.textContent;
    api.emit.connection("open");
    await sleep(20);
    expect({ unauthorized, open: banner() }).toEqual({ unauthorized: UI_MESSAGES.relayUnauthorized, open: null });
  });

  it("tw-relay-banner: unauthorized の間は、設定のパネルを connection のタブで開いた状態にし、メニューとほかのパネルは開けない", async () => {
    const { api } = await boot({ connection: "open" });
    api.emit.connection("unauthorized");
    await flush();
    const opened = { panel: openedTitle(), tab: selectedSettingsTab() };
    click(UI_MARKS.launcherHandle);
    const menu = expanded(UI_MARKS.launcherHandle);
    click(UI_MARKS.todoButton);
    await flush();
    click(UI_MARKS.panelClose);
    await flush();
    expect({ opened, menu, after: { panel: openedTitle(), tab: selectedSettingsTab() } }).toEqual({
      opened: { panel: LAUNCHER_ITEMS.settings.title, tab: settingsTab("connection") },
      menu: false,
      after: { panel: LAUNCHER_ITEMS.settings.title, tab: settingsTab("connection") },
    });
  });

  it("tw-capabilities: capabilities.openModelsFolder・openOrcaApp が false の時、model-folder-open と orca-open-button が DOM に無い", async () => {
    await boot({ store: ORCA_STORE, link: "connected", capabilities: { openModelsFolder: false, openOrcaApp: false } });
    click("launcher:settings");
    await sleep(20);
    expect(mark(UI_MARKS.modelFolderOpen)).toBe(null);
    const settingsShown = countOf(UI_MARKS.modelReload);
    click("launcher:tasks");
    await flush();
    expect({ settingsShown, orcaOpen: countOf("orca-open-button"), stack: countOf("item-stack"), panel: openedTitle() }).toEqual({
      settingsShown: 1,
      orcaOpen: 0,
      stack: 1,
      panel: LAUNCHER_ITEMS.tasks.title,
    });
  });

  it("tw-capabilities: capabilities.windowControl が false の時、設定のパネルに window-hide が無い", async () => {
    await boot({ capabilities: { windowControl: false } });
    click("launcher:settings");
    await sleep(20);
    expect({ settingsShown: countOf(UI_MARKS.modelReload), hide: countOf(UI_MARKS.windowHide) }).toEqual({ settingsShown: 1, hide: 0 });
  });

  it("tw-capabilities: storeSnapshot と modelList が失敗しても、EMPTY_STORE と既定のモデルで描き、後から届いた保存データで描き直す", async () => {
    const { api, bootCalls, canvas } = await boot({ snapshotFails: true, models: async () => ({ ok: false, code: "relay-unreachable" }) });
    const drawn = {
      handle: countOf(UI_MARKS.launcherHandle),
      bootCalls: [...bootCalls],
      stage: stageOf(canvas),
      voice: mark(UI_MARKS.voiceToggle)?.getAttribute("aria-pressed"),
    };
    api.emit.store(withVoice(EMPTY_STORE, { enabled: false }));
    expect({ drawn, voiceAfterHello: mark(UI_MARKS.voiceToggle)?.getAttribute("aria-pressed") }).toEqual({
      drawn: { handle: 1, bootCalls: [DEFAULT_ENTRY.rootUrl], stage: STAGE_STATE.ready, voice: "true" },
      voiceAfterHello: "false",
    });
  });

  it("tw-asset-blob: 背景は fetchAsset の Blob から作った blob: の URL を img の src にし、モデルを替えたら前の URL を revoke する", async () => {
    const { api, background } = await boot({ store: withModel(EMPTY_STORE, MINI_REF) });
    const firstUrl = background.getAttribute("src") ?? "";
    const first = { blob: firstUrl.startsWith("blob:"), asset: assetOf(firstUrl) };
    api.emit.store(withModel(EMPTY_STORE, DEFAULT_MODEL));
    await sleep(20);
    expect(objectUrls.revoked).toEqual([firstUrl]);
    expect({ first, second: assetOf(background.getAttribute("src")), fetched: api.assets }).toEqual({
      first: { blob: true, asset: MINI_ENTRY.backgroundUrl },
      second: DEFAULT_ENTRY.backgroundUrl,
      fetched: [MINI_ENTRY.backgroundUrl, DEFAULT_ENTRY.backgroundUrl],
    });
  });

  it("tw-asset-blob: 接続が閉じても、2 回目の open で hello の保存データに置き換わっても、表示中の背景はそのまま", async () => {
    const store = withModel(EMPTY_STORE, MINI_REF);
    const { api, background } = await boot({ store });
    const shown = background.getAttribute("src");
    api.emit.connection("reconnecting");
    await sleep(20);
    const whileClosed = background.getAttribute("src");
    api.emit.connection("open");
    api.emit.store(store);
    await sleep(20);
    expect({ whileClosed, reopened: background.getAttribute("src"), revoked: objectUrls.revoked, fetched: api.assets }).toEqual({
      whileClosed: shown,
      reopened: shown,
      revoked: [],
      fetched: [MINI_ENTRY.backgroundUrl],
    });
  });
});

describe("renderer の組み立て: 接続のタブ", () => {
  const CLIENT_TOKEN = "q7Vt2Lm9Xc4Rb8Np1Kd6Hs3Fw0Jy5Gz-Ua_Te2Ok8Bi";
  const REMOTE_CONNECTION: ConnectionConfig = { mode: "remote", url: "http://192.168.0.120:47821", token: CLIENT_TOKEN };
  const stageOf = (canvas: HTMLElement): string | null => canvas.getAttribute(STAGE_STATE.attribute);

  const submitConnection = async (config: ConnectionConfig): Promise<void> => {
    fill(mark<HTMLSelectElement>(UI_MARKS.connectionMode), config.mode, "change");
    fill(mark<HTMLInputElement>(UI_MARKS.connectionUrl), config.url);
    fill(mark<HTMLInputElement>(UI_MARKS.connectionToken), config.token);
    click(UI_MARKS.connectionSave);
    await sleep(20);
  };

  it("tw-connection: 接続先が無いまま起動すると connection のタブで開き、メニューは開けず、canvas に何も描かず modelList・clientReady を呼ばない。保存が connection-invalid-url なら connection-status にその文、成功なら reconnect を 1 回呼び capabilities() を読み直して model-folder-open が出る。open で modelList と clientReady が 1 回ずつで data-stage が ready、reconnecting から open に戻っても増えない", async () => {
    const { api, platform, canvas, reconnects } = await boot({ connection: "not-configured", savedConnection: { ok: true, value: null } });
    click(UI_MARKS.launcherHandle);
    const locked = {
      panel: openedTitle(),
      tab: selectedSettingsTab(),
      menu: expanded(UI_MARKS.launcherHandle),
      stage: stageOf(canvas),
      calls: { modelList: api.calls.modelList, clientReady: api.calls.clientReady },
      folderOpen: countOf(UI_MARKS.modelFolderOpen),
      status: text(UI_MARKS.connectionStatus),
    };
    platform.connection.saveReply.current = { ok: false, code: "connection-invalid-url" };
    await submitConnection({ mode: "remote", url: "ftp://192.168.0.120", token: CLIENT_TOKEN });
    const invalid = { status: text(UI_MARKS.connectionStatus), reconnects: reconnects.count, tab: selectedSettingsTab() };
    platform.connection.saveReply.current = { ok: true, value: true };
    await submitConnection(LOCAL_CONNECTION);
    const saved = { reconnects: reconnects.count, folderOpen: countOf(UI_MARKS.modelFolderOpen), status: text(UI_MARKS.connectionStatus) };
    api.emit.connection("open");
    await sleep(20);
    const opened = { clientReady: api.calls.clientReady, stage: stageOf(canvas) };
    const modelListAfterOpen = api.calls.modelList;
    api.emit.connection("reconnecting");
    api.emit.connection("open");
    await sleep(20);
    expect(locked).toEqual({
      panel: LAUNCHER_ITEMS.settings.title,
      tab: settingsTab("connection"),
      menu: false,
      stage: null,
      calls: { modelList: 0, clientReady: 0 },
      folderOpen: 0,
      status: UI_MESSAGES.connectionStateNotConfigured,
    });
    expect(invalid).toEqual({ status: UI_MESSAGES.connectionInvalidUrl, reconnects: 0, tab: settingsTab("connection") });
    expect({ saved, saves: platform.connection.saves }).toEqual({
      saved: { reconnects: 1, folderOpen: 1, status: UI_MESSAGES.connectionStateConnecting },
      saves: [{ mode: "remote", url: "ftp://192.168.0.120", token: CLIENT_TOKEN }, LOCAL_CONNECTION],
    });
    expect(modelListAfterOpen).toBe(1);
    expect(api.calls.modelList).toBe(1);
    expect({ opened, clientReady: api.calls.clientReady }).toEqual({ opened: { clientReady: 1, stage: STAGE_STATE.ready }, clientReady: 1 });
  });

  it.each([
    ["接続の設定が local のまま接続先が無い", { ok: true, value: LOCAL_CONNECTION } as const, UI_MESSAGES.connectionLocalFailed],
    ["接続の設定を読めない（connection-io）", { ok: false, code: "connection-io" } as const, UI_MESSAGES.connectionIo],
  ])("tw-connection: %s時は、connection-status に失敗の文を出す", async (_name, savedConnection, expected) => {
    await boot({ connection: "not-configured", savedConnection });
    expect({ tab: selectedSettingsTab(), status: text(UI_MARKS.connectionStatus) }).toEqual({ tab: settingsTab("connection"), status: expected });
  });

  it("tw-connection: 接続先が保存済みで reconnecting の間に model-reload を押しても modelList は 0 回で、open の後に 1 回。clientReady が失敗しても data-stage が ready", async () => {
    const { api, canvas } = await boot({ connection: "reconnecting", savedConnection: { ok: true, value: REMOTE_CONNECTION }, clientReadyFails: true });
    click("launcher:settings");
    await sleep(20);
    click(UI_MARKS.modelReload);
    await sleep(20);
    const beforeOpen = api.calls.modelList;
    api.emit.connection("open");
    await sleep(20);
    expect(api.calls.modelList).toBe(1);
    expect({ beforeOpen, clientReady: api.calls.clientReady, stage: stageOf(canvas) }).toEqual({ beforeOpen: 0, clientReady: 1, stage: STAGE_STATE.ready });
  });

  const NEXT_REMOTE: ConnectionConfig = { mode: "remote", url: "http://192.168.0.121:47821", token: "Zr4Wq8Ny2Lb6Tc0Vm3Xd7Hs1Kf5Gj9Pa-Ue_Io4Ah2" };
  const NEXT_MCP: McpInfo = { state: "listening", url: "http://192.168.0.121:47821/mcp", token: "token-next" };
  const mcpUrl = (): string | null => document.querySelector(".mcp-url")?.textContent ?? null;

  const openConnectionTab = async (): Promise<void> => {
    click("launcher:settings");
    await sleep(20);
    click(settingsTab("connection"));
  };

  it("tw-connection-reread: remote の接続先を別の remote に替えて保存すると、次の open で mcpInfo とモデルの一覧を読み直し、MCP の欄と描くモデルが新しいサーバーのものになる。その後 reconnecting から open に戻っても読み直さない", async () => {
    const catalog: { current: ModelCatalog } = { current: { entries: [DEFAULT_ENTRY], userDir: "/data/models" } };
    const store = withModel(EMPTY_STORE, MINI_REF);
    const { api, stage, bootCalls } = await boot({
      store,
      savedConnection: { ok: true, value: REMOTE_CONNECTION },
      models: async () => ({ ok: true, value: catalog.current }),
    });
    await openConnectionTab();
    const before = { url: mcpUrl(), modelList: api.calls.modelList, booted: [...bootCalls] };
    api.mcp.current = NEXT_MCP;
    catalog.current = MODEL_CATALOG;
    await submitConnection(NEXT_REMOTE);
    api.emit.store(store);
    api.emit.connection("open");
    await sleep(20);
    const reread = { url: mcpUrl(), mcpInfo: api.calls.mcpInfo, modelList: api.calls.modelList, loads: stage.modelLoads.map((source) => source.rootUrl) };
    api.emit.connection("reconnecting");
    api.emit.connection("open");
    await sleep(20);
    expect(before).toEqual({ url: "http://127.0.0.1:47821/mcp", modelList: 1, booted: [DEFAULT_ENTRY.rootUrl] });
    expect(reread).toEqual({ url: NEXT_MCP.url, mcpInfo: 2, modelList: 2, loads: [MINI_ENTRY.rootUrl] });
    expect({ mcpInfo: api.calls.mcpInfo, modelList: api.calls.modelList }).toEqual({ mcpInfo: 2, modelList: 2 });
  });

  it("tw-connection-reread: 前のサーバーでも新しいサーバーでも選んだモデルが invalid の時、保存の後の open の読み直しで一覧を取り直しても、同じ problem と requested の組の modelFallback を出し直さない", async () => {
    const store = withModel(EMPTY_STORE, BROKEN_REF);
    const { api, advance, bubbles } = await boot({ store, savedConnection: { ok: true, value: REMOTE_CONNECTION } });
    await advance(TELL_MS);
    await openConnectionTab();
    await advance(TELL_MS);
    await submitConnection(NEXT_REMOTE);
    api.emit.store(store);
    api.emit.connection("open");
    await sleep(20);
    await advance(TELL_MS);
    expect({ modelList: api.calls.modelList, announced: announcedIn(bubbles.shown()) }).toEqual({ modelList: 2, announced: [UI_MESSAGES.modelFallback] });
  });

  it("tw-connection-reread: 保存の後、open の前に開いたニュースのパネルは、open で newsRaw を読み直す", async () => {
    const { api } = await boot({ savedConnection: { ok: true, value: REMOTE_CONNECTION } });
    await openConnectionTab();
    await submitConnection(NEXT_REMOTE);
    click("launcher:news");
    await sleep(20);
    const before = api.calls.newsRaw;
    api.emit.connection("open");
    await sleep(20);
    expect({ before, after: api.calls.newsRaw }).toEqual({ before: 1, after: 2 });
  });

  describe("保存の後の最初の open の clientReady", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    const countRuntimeStarts = (): { readonly count: () => number } => {
      const create = characterRuntime.createCharacterRuntime;
      const starts = { value: 0 };
      vi.spyOn(characterRuntime, "createCharacterRuntime").mockImplementation((handles, runtimeDeps) => {
        const runtime = create(handles, runtimeDeps);
        return {
          ...runtime,
          start: () => {
            starts.value += 1;
            runtime.start();
          },
        };
      });
      return { count: () => starts.value };
    };

    const orcaShown = (): readonly string[] => marks().filter((shown) => orcaMarks.includes(shown));

    it("tw-connection-reread: 保存の後の最初の open で clientReady を 1 回送り、返った link で Orca の UI を出し分ける。2 回目以降の open では送らず、キャラクターの動きの開始は起動の 1 回だけ", async () => {
      const starts = countRuntimeStarts();
      const { api } = await boot({ store: ORCA_STORE, link: "disconnected", savedConnection: { ok: true, value: REMOTE_CONNECTION } });
      const booted = { clientReady: api.calls.clientReady, starts: starts.count(), chat: marks().includes("launcher:chat") };
      await openConnectionTab();
      api.readyLink.current = "connected";
      await submitConnection(NEXT_REMOTE);
      api.emit.store(ORCA_STORE);
      api.emit.connection("open");
      await sleep(20);
      const reread = { clientReady: api.calls.clientReady, chat: marks().includes("launcher:chat") };
      api.emit.connection("reconnecting");
      api.emit.connection("open");
      await sleep(20);
      expect({ booted, reread }).toEqual({ booted: { clientReady: 1, starts: 1, chat: false }, reread: { clientReady: 2, chat: true } });
      expect({ clientReady: api.calls.clientReady, starts: starts.count() }).toEqual({ clientReady: 2, starts: 1 });
    });

    it("tw-connection-reread: 保存の後の open の clientReady の返りを待つ間にもう一度保存すると、古い返りの link を当てず、新しいサーバーの link のまま", async () => {
      const ready = gate();
      const { api } = await boot({ store: ORCA_STORE, link: "disconnected", savedConnection: { ok: true, value: REMOTE_CONNECTION } });
      await openConnectionTab();
      api.readyLink.current = "connected";
      api.gates.set("client-ready", ready.promise);
      await submitConnection(NEXT_REMOTE);
      api.emit.store(ORCA_STORE);
      api.emit.connection("open");
      await sleep(20);
      const pending = api.calls.clientReady;
      api.gates.delete("client-ready");
      api.readyLink.current = "disconnected";
      await submitConnection(REMOTE_CONNECTION);
      api.emit.store(ORCA_STORE);
      api.emit.link("disconnected");
      api.emit.connection("open");
      await sleep(20);
      ready.open();
      await sleep(20);
      expect({ pending, clientReady: api.calls.clientReady, orca: orcaShown() }).toEqual({ pending: 2, clientReady: 3, orca: [] });
    });
  });

  describe("保存をまたいだ HTTP の結果", () => {
    const SAVED_REMOTE = { savedConnection: { ok: true, value: REMOTE_CONNECTION } } as const;
    const OLD_MCP: McpInfo = { state: "listening", url: "http://192.168.0.120:47821/mcp", token: "token-old" };
    const CHIYODA: readonly PlaceCandidate[] = [{ prefecture: "東京都", label: "千代田区千代田", latitude: 35.69, longitude: 139.75 }];
    const withMcpEnabled = (store: StoreData): StoreData => ({ ...store, settings: { ...store.settings, mcp: { enabled: true } } });
    const clickRegenerate = (): void => {
      document.querySelector<HTMLElement>('[name="token-regenerate"]')?.click();
    };

    const switchServer = async (api: ReturnType<typeof launch>["api"]): Promise<void> => {
      click(settingsTab("connection"));
      await submitConnection(NEXT_REMOTE);
      api.emit.connection("open");
      await sleep(20);
    };

    it("ニュースの取得の途中で接続の設定を保存すると、前のサーバーから届いたニュースを保存データへ入れない", async () => {
      const news = gate();
      const { api } = await boot(SAVED_REMOTE);
      api.gates.set("news-raw", news.promise);
      click("launcher:news");
      await sleep(20);
      api.gates.delete("news-raw");
      click("launcher:settings");
      await sleep(20);
      await switchServer(api);
      news.open();
      await sleep(20);
      expect(api.mutations.filter((mutation) => mutation.op === "news.ingest-rss")).toEqual([]);
    });

    it("MCP の情報の取得の途中で接続の設定を保存すると、前のサーバーが返した MCP の情報で、新しいサーバーから読み直した情報を上書きしない", async () => {
      const info = gate();
      const { api } = await boot(SAVED_REMOTE);
      click("launcher:settings");
      await sleep(20);
      api.mcp.current = OLD_MCP;
      api.gates.set("mcp-info", info.promise);
      api.emit.store(withMcpEnabled(EMPTY_STORE));
      await sleep(20);
      api.gates.delete("mcp-info");
      api.mcp.current = NEXT_MCP;
      await switchServer(api);
      info.open();
      await sleep(20);
      api.emit.store(withFraming(withMcpEnabled(EMPTY_STORE), "chest"));
      await sleep(20);
      expect(mcpUrl()).toBe(NEXT_MCP.url);
    });

    it("トークンの再発行の途中で接続の設定を保存すると、前のサーバーが返した MCP の情報で、新しいサーバーから読み直した情報を上書きしない", async () => {
      const renewed = gate();
      const { api } = await boot(SAVED_REMOTE);
      click("launcher:settings");
      await sleep(20);
      click(settingsTab("mcp"));
      api.mcp.current = OLD_MCP;
      api.gates.set("mcp-regenerate", renewed.promise);
      clickRegenerate();
      clickRegenerate();
      await sleep(20);
      api.gates.delete("mcp-regenerate");
      api.mcp.current = NEXT_MCP;
      await switchServer(api);
      renewed.open();
      await sleep(20);
      api.emit.store(withFraming(EMPTY_STORE, "chest"));
      await sleep(20);
      expect(mcpUrl()).toBe(NEXT_MCP.url);
    });

    it("clientReady の途中で接続の設定を保存すると、前のサーバーが返した接続の状態ではなく、新しいサーバーの接続の状態で Orca の UI を出し分ける", async () => {
      const ready = gate();
      const harness = launch({ ...SAVED_REMOTE, store: ORCA_STORE, link: "connected" });
      harness.api.gates.set("client-ready", ready.promise);
      await sleep(20);
      const pending = harness.api.calls.clientReady;
      harness.api.gates.delete("client-ready");
      harness.api.readyLink.current = "disconnected";
      click("launcher:settings");
      await sleep(20);
      click(settingsTab("connection"));
      await submitConnection(NEXT_REMOTE);
      harness.api.emit.link("disconnected");
      harness.api.emit.connection("open");
      await sleep(20);
      ready.open();
      await harness.booted;
      await sleep(20);
      expect({ pending, clientReady: harness.api.calls.clientReady, orca: marks().filter((shown) => orcaMarks.includes(shown)) }).toEqual({
        pending: 1,
        clientReady: 2,
        orca: [],
      });
    });

    it("郵便番号の検索の途中で接続の設定を保存すると、前のサーバーで引いた地点を新しいサーバーへ保存しない", async () => {
      const lookup = gate();
      const { api } = await boot(SAVED_REMOTE);
      click("launcher:settings");
      await sleep(20);
      api.postal.reply.current = { ok: true, value: CHIYODA };
      api.gates.set("place-lookup-postal", lookup.promise);
      fill(mark<HTMLInputElement>(UI_MARKS.postalInput), "1000001");
      mark<HTMLInputElement>(UI_MARKS.postalInput)?.form?.requestSubmit();
      await sleep(20);
      await switchServer(api);
      lookup.open();
      await sleep(20);
      expect({ lookups: api.postal.lookups.length, saved: settingsUpdates(api.mutations) }).toEqual({ lookups: 1, saved: [] });
    });

    it("モデルの一覧の取得の途中で接続の設定を保存すると、前のサーバーの一覧で、新しいサーバーの一覧から決めた描くモデルを上書きしない", async () => {
      const list = gate();
      const held: { current: Promise<void> | undefined } = { current: undefined };
      const catalog: { current: ModelCatalog } = { current: { entries: [DEFAULT_ENTRY], userDir: "/data/models" } };
      const { api, stage } = await boot({
        ...SAVED_REMOTE,
        store: withModel(EMPTY_STORE, MINI_REF),
        models: async () => {
          const value = catalog.current;
          await held.current;
          return { ok: true, value };
        },
      });
      click("launcher:settings");
      await sleep(20);
      held.current = list.promise;
      click(UI_MARKS.modelReload);
      await sleep(20);
      held.current = undefined;
      catalog.current = MODEL_CATALOG;
      await switchServer(api);
      list.open();
      await sleep(20);
      expect({ modelList: api.calls.modelList, loads: stage.modelLoads.map((source) => source.rootUrl) }).toEqual({ modelList: 3, loads: [MINI_ENTRY.rootUrl] });
    });
  });
});

describe("renderer の組み立て: 狭い幅のニュース・通知のパネルを開く時の状態", () => {
  const WIDE = 1280;
  const NARROW = 600;
  const newsItem = (id: string): NewsItem => ({
    id,
    source: "rss",
    title: id,
    summary: null,
    url: null,
    tag: "tag",
    publishedAt: AT,
    reactionText: null,
  });
  const KINDS = [
    {
      name: "news",
      launcher: "launcher:news",
      rowOf: (id: string): string => `[name="news-item"][data-news-id="${id}"]`,
      detailTitle: ".news-detail-title",
      store: { ...EMPTY_STORE, news: [newsItem("a"), newsItem("b")] },
      link: "disconnected" as const,
    },
    {
      name: "notices",
      launcher: "launcher:notices",
      rowOf: (id: string): string => `[data-notice-id="${id}"]`,
      detailTitle: ".notice-detail-title",
      store: storeWith({ notices: [notice("a", true), notice("b", true)] }),
      link: "connected" as const,
    },
  ];

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const pick = (rowOf: (id: string) => string, id: string): void => {
    document.querySelector<HTMLElement>(rowOf(id))?.click();
  };

  const shape = (detailTitle: string) => ({
    list: countOf(UI_MARKS.splitList),
    back: countOf(UI_MARKS.splitBack),
    detail: document.querySelector(detailTitle)?.textContent ?? null,
  });

  it.each(KINDS)("tw-split-reopen: $name を広い幅で選んで閉じ、狭い幅で開くと、一覧だけを出す（選んだ項目は保つ）", async (kind) => {
    const viewport = stubViewport(WIDE);
    await boot({ store: kind.store, link: kind.link });
    click(kind.launcher);
    await flush();
    pick(kind.rowOf, "b");
    viewport.resize(NARROW);
    click(UI_MARKS.panelClose);
    await flush();
    click(kind.launcher);
    await flush();
    expect({ ...shape(kind.detailTitle), kept: document.querySelector(kind.rowOf("b"))?.getAttribute("aria-pressed") }).toEqual({
      list: 1,
      back: 0,
      detail: null,
      kept: "true",
    });
  });

  it.each(KINDS)("tw-split-reopen: $name を狭い幅で詳細まで開いて閉じ、開き直すと、一覧だけを出す", async (kind) => {
    stubViewport(NARROW);
    await boot({ store: kind.store, link: kind.link });
    click(kind.launcher);
    await flush();
    pick(kind.rowOf, "b");
    const opened = shape(kind.detailTitle);
    click(UI_MARKS.panelClose);
    await flush();
    click(kind.launcher);
    await flush();
    expect({ opened, reopened: shape(kind.detailTitle) }).toEqual({
      opened: { list: 0, back: 1, detail: "b" },
      reopened: { list: 1, back: 0, detail: null },
    });
  });

  it.each(KINDS)("tw-split-reopen: $name の詳細を狭い幅で出している間は、保存データの変更で描き直しても、同じ項目の詳細のまま", async (kind) => {
    stubViewport(NARROW);
    const { api } = await boot({ store: kind.store, link: kind.link });
    click(kind.launcher);
    await flush();
    pick(kind.rowOf, "b");
    api.emit.store({ ...kind.store, todos: [todoItem("t1", "牛乳")] });
    expect(shape(kind.detailTitle)).toEqual({ list: 0, back: 1, detail: "b" });
  });

  it.each(KINDS)("tw-split-reopen: $name を広い幅で選んでも、その後に狭くなった時に詳細へ替わらない（一覧のまま）", async (kind) => {
    const viewport = stubViewport(WIDE);
    await boot({ store: kind.store, link: kind.link });
    click(kind.launcher);
    await flush();
    pick(kind.rowOf, "b");
    viewport.resize(NARROW);
    expect(shape(kind.detailTitle)).toEqual({ list: 1, back: 0, detail: null });
  });
});

describe("renderer の組み立て: ワークスペースペイン", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const attr = (name: string, attribute: string): string | null => mark(name)?.getAttribute(attribute) ?? null;
  const paneSlot = (): HTMLElement | null => mark(UI_MARKS.paneSlot);
  const openedPanel = (): string | null => mark(UI_MARKS.panel)?.getAttribute("data-panel") ?? null;
  const paneState = (): string | null => document.documentElement.getAttribute("data-pane");
  const countIn = (parent: string, child: string): number => document.querySelectorAll(`${selectorOf(parent)} ${selectorOf(child)}`).length;
  const tabIds = (): readonly string[] =>
    Array.from(document.querySelectorAll(`[${UI_ATTRIBUTE}^="${UI_MARKS.paneTabPrefix}"]`), (tab) =>
      (tab.getAttribute(UI_ATTRIBUTE) ?? "").slice(UI_MARKS.paneTabPrefix.length),
    );
  const tab = (panel: string): string => `${UI_MARKS.paneTabPrefix}${panel}`;
  const pressEscape = (): void => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  };

  it("tw-pane-boot: 幅 1280 で起動すると、ペインの中にニュースのパネルが data-docked で入り、幕が無く、html の data-pane が open。panel-open のセリフは頼まない", async () => {
    stubViewport(WIDE_WIDTH);
    const { api } = await boot();
    expect({
      panel: paneSlot()?.querySelector('[data-ui="panel"]')?.getAttribute("data-panel"),
      docked: paneSlot()?.querySelector('[data-ui="panel"]')?.getAttribute("data-docked"),
      selected: attr(tab("news"), "aria-selected"),
      backdrop: countOf(UI_MARKS.panelBackdrop),
      pane: paneState(),
      panelOpen: api.requests.filter((trigger) => trigger.kind === "panel-open"),
    }).toEqual({ panel: "news", docked: "true", selected: "true", backdrop: 0, pane: "open", panelOpen: [] });
  });

  it("tw-pane-tabs-link: Orca 未接続ならタブは 5 つでチャットの案内が出る。link が connected になるとタブが 7 つになり、開いているチャットが一覧と履歴と送信のフォームに描き直される", async () => {
    stubViewport(WIDE_WIDTH);
    const { api } = await boot({ store: HOME_AND_C2, link: "disconnected" });
    const before = tabIds();
    click(tab("chat"));
    await flush();
    const offline = countOf(UI_MARKS.chatOffline);
    api.emit.link("connected");
    await flush();
    expect({ before, offline, after: tabIds(), offlineAfter: countOf(UI_MARKS.chatOffline), list: countOf(UI_MARKS.splitList), form: countOf(UI_MARKS.chatPaneForm), opened: openedPanel() }).toEqual({
      before: ["news", "chat", "schedule", "todo", "settings"],
      offline: 1,
      after: ["news", "chat", "notices", "tasks", "schedule", "todo", "settings"],
      offlineAfter: 0,
      list: 1,
      form: 1,
      opened: "chat",
    });
  });

  it("tw-pane-offline-settings: チャットの案内のボタンで、ペインに設定が入り、Orca のタブか接続のタブが選ばれる", async () => {
    stubViewport(WIDE_WIDTH);
    await boot({ link: "disconnected" });
    click(tab("chat"));
    await flush();
    click(UI_MARKS.chatOfflineOrca);
    await flush();
    const orca = { panel: openedPanel(), tab: attr(`${UI_MARKS.settingsTabPrefix}orca`, "aria-selected"), inPane: paneSlot()?.querySelector('[data-panel="settings"]') !== null };
    click(tab("chat"));
    await flush();
    click(UI_MARKS.chatOfflineConnection);
    await flush();
    expect({ orca, connection: attr(`${UI_MARKS.settingsTabPrefix}connection`, "aria-selected") }).toEqual({
      orca: { panel: "settings", tab: "true", inPane: true },
      connection: "true",
    });
  });

  it("tw-pane-toggle: 畳むボタンでパネルが無くなり data-pane が closed になって日付が長い形になり、もう一度押すと最後のタブのパネルが戻る。畳んでいる間に Todo のボタンを押すとペインが開く", async () => {
    stubViewport(WIDE_WIDTH);
    await boot();
    click(tab("schedule"));
    await flush();
    const opened = { date: text(UI_MARKS.date), pane: paneState() };
    click(UI_MARKS.paneToggle);
    await flush();
    const closed = { panels: countOf(UI_MARKS.panel), pane: paneState(), date: text(UI_MARKS.date) };
    click(UI_MARKS.paneToggle);
    await flush();
    const reopened = { panel: openedPanel(), pane: paneState() };
    click(UI_MARKS.paneToggle);
    await flush();
    click(UI_MARKS.todoButton);
    await flush();
    expect({ opened, closed, reopened, todo: openedPanel(), pane: paneState() }).toEqual({
      opened: { date: "12/15（火）", pane: "open" },
      closed: { panels: 0, pane: "closed", date: "2026年12月15日（火）" },
      reopened: { panel: "schedule", pane: "open" },
      todo: "todo",
      pane: "open",
    });
  });

  it("tw-pane-disconnect: 接続中に通知を開いて link が disconnected になると、ペインにチャットの案内が入り、通知とタスクのタブが無くなる。チャットを開いていた時は同じタブのまま案内に描き直される", async () => {
    stubViewport(WIDE_WIDTH);
    const { api } = await boot({ store: ORCA_STORE, link: "connected" });
    click(tab("notices"));
    await flush();
    api.emit.link("disconnected");
    await flush();
    const fromNotices = { opened: openedPanel(), offline: countOf(UI_MARKS.chatOffline), tabs: tabIds() };
    api.emit.link("connected");
    await flush();
    click(tab("chat"));
    await flush();
    api.emit.link("disconnected");
    await flush();
    expect({ fromNotices, fromChat: { opened: openedPanel(), offline: countOf(UI_MARKS.chatOffline) } }).toEqual({
      fromNotices: { opened: "chat", offline: 1, tabs: ["news", "chat", "schedule", "todo", "settings"] },
      fromChat: { opened: "chat", offline: 1 },
    });
  });

  it("tw-pane-disconnect: 幅 600 では、開いている通知のパネルは link が disconnected になると閉じる", async () => {
    const { api } = await boot({ store: ORCA_STORE, link: "connected" });
    click("launcher:notices");
    await flush();
    api.emit.link("disconnected");
    await flush();
    expect(openedPanel()).toBe(null);
  });

  it("tw-pane-lock: 畳んだ後に接続が unauthorized になると、ペインが開いて設定の接続のタブが入り、ほかのタブが disabled。open に戻ると disabled が外れる", async () => {
    stubViewport(WIDE_WIDTH);
    const { api } = await boot();
    click(UI_MARKS.paneToggle);
    await flush();
    api.emit.connection("unauthorized");
    await flush();
    const locked = {
      pane: paneState(),
      opened: openedPanel(),
      connection: attr(`${UI_MARKS.settingsTabPrefix}connection`, "aria-selected"),
      news: attr(tab("news"), "disabled"),
      settings: attr(tab("settings"), "disabled"),
    };
    api.emit.connection("open");
    await flush();
    expect({ locked, released: attr(tab("news"), "disabled") }).toEqual({
      locked: { pane: "open", opened: "settings", connection: "true", news: "", settings: null },
      released: null,
    });
  });

  it("tw-pane-no-close: 幅 1280 では、開いているタブをもう一度押しても、Escape でも、パネルが残る", async () => {
    stubViewport(WIDE_WIDTH);
    await boot();
    click(tab("news"));
    await flush();
    const afterTab = openedPanel();
    pressEscape();
    await flush();
    expect({ afterTab, afterEscape: openedPanel() }).toEqual({ afterTab: "news", afterEscape: "news" });
  });

  it("tw-pane-no-close: 幅 600 では、ランチャーで同じパネルを選ぶと閉じ、Escape でも閉じる", async () => {
    await boot();
    click("launcher:news");
    await flush();
    const opened = openedPanel();
    click("launcher:news");
    await flush();
    const afterSame = openedPanel();
    click("launcher:news");
    await flush();
    pressEscape();
    await flush();
    expect({ opened, afterSame, afterEscape: openedPanel() }).toEqual({ opened: "news", afterSame: null, afterEscape: null });
  });

  it("tw-pane-width-cross: 幅 768 のパネルはペインに入り、767 でシートになり、768 でまたペインに入る。1099 のニュースは一覧だけ、1100 は一覧と詳細", async () => {
    const viewport = stubViewport(768);
    await boot({ store: { ...EMPTY_STORE, news: [{ id: "n1", source: "rss", title: "記事", summary: null, url: null, tag: "tag", publishedAt: AT, reactionText: null }] } });
    const docked = (): boolean => paneSlot()?.querySelector('[data-docked="true"]') !== null;
    const atPane = { docked: docked(), backdrop: countOf(UI_MARKS.panelBackdrop) };
    viewport.resize(767);
    const atSheet = { docked: docked(), backdrop: countOf(UI_MARKS.panelBackdrop), close: countOf(UI_MARKS.panelClose), opened: openedPanel() };
    viewport.resize(768);
    const backToPane = { docked: docked(), backdrop: countOf(UI_MARKS.panelBackdrop) };
    viewport.resize(1099);
    const stacked = { list: countOf(UI_MARKS.splitList), detail: countOf(UI_MARKS.splitDetail) };
    viewport.resize(1100);
    expect({ atPane, atSheet, backToPane, stacked, split: { list: countOf(UI_MARKS.splitList), detail: countOf(UI_MARKS.splitDetail) } }).toEqual({
      atPane: { docked: true, backdrop: 0 },
      atSheet: { docked: false, backdrop: 1, close: 1, opened: "news" },
      backToPane: { docked: true, backdrop: 0 },
      stacked: { list: 1, detail: 0 },
      split: { list: 1, detail: 1 },
    });
  });

  it("tw-chat-stacked: 幅 900 では、チャットのタブは一覧だけ。行を押すと戻るボタンと送信のフォームだけになり、送るとそのチャットが orcaSendChat に渡る。戻るボタンで一覧に戻る", async () => {
    stubViewport(900);
    const { api } = await boot({ store: HOME_AND_C2, link: "connected" });
    click(tab("chat"));
    await flush();
    const list = { list: countOf(UI_MARKS.splitList), form: countOf(UI_MARKS.chatPaneForm), back: countOf(UI_MARKS.splitBack) };
    document.querySelector<HTMLElement>('[name="chat-select"][data-chat-id="c2"]')?.click();
    await flush();
    const detail = { list: countOf(UI_MARKS.splitList), form: countOf(UI_MARKS.chatPaneForm), back: countOf(UI_MARKS.splitBack) };
    fill(mark<HTMLInputElement>(UI_MARKS.chatPaneInput), "こんにちは");
    mark(UI_MARKS.chatPaneSend)?.click();
    await flush();
    click(UI_MARKS.splitBack);
    await flush();
    expect({ list, detail, calls: api.orca.chats, backToList: { list: countOf(UI_MARKS.splitList), form: countOf(UI_MARKS.chatPaneForm) } }).toEqual({
      list: { list: 1, form: 0, back: 0 },
      detail: { list: 0, form: 1, back: 1 },
      calls: [{ chatId: "c2", text: "こんにちは" }],
      backToList: { list: 1, form: 0 },
    });
  });

  it("tw-pane-badge-link: 未読の通知 2 件で起動して link が connected になると、通知のタブに badge が 1 つ付き aria-label が未読の件数を表す。disconnected で通知のタブごと消える", async () => {
    stubViewport(WIDE_WIDTH);
    const { api } = await boot({ store: storeWith({ notices: [notice("a", false), notice("b", false)] }), link: "disconnected" });
    const before = countOf(tab("notices"));
    api.emit.link("connected");
    await flush();
    const connected = { badge: countIn(tab("notices"), UI_MARKS.badge), label: attr(tab("notices"), "aria-label") };
    api.emit.link("disconnected");
    await flush();
    expect({ before, connected, after: countOf(tab("notices")) }).toEqual({
      before: 0,
      connected: { badge: 1, label: "通知（未読 2 件）" },
      after: 0,
    });
  });

  const NEXT_MCP: McpInfo = { state: "listening", url: "http://192.168.0.121:47821/mcp", token: "token-next" };
  const mcpUrl = (): string | null => document.querySelector(".mcp-url")?.textContent ?? null;
  const collapseAndExpand = async (): Promise<void> => {
    click(UI_MARKS.paneToggle);
    await flush();
    click(UI_MARKS.paneToggle);
    await sleep(20);
  };

  it("tw-pane-reopen-settings: 畳んで開き直すと、設定のパネルは mcpInfo を読み直した新しい値で描かれる", async () => {
    stubViewport(WIDE_WIDTH);
    const { api } = await boot();
    click(tab("settings"));
    await sleep(20);
    const before = mcpUrl();
    api.mcp.current = NEXT_MCP;
    await collapseAndExpand();
    expect({ before, after: mcpUrl(), opened: openedPanel() }).toEqual({ before: "http://127.0.0.1:47821/mcp", after: NEXT_MCP.url, opened: "settings" });
  });

  it("tw-pane-reopen-settings: 狭い幅で開いた設定を閉じて 768 以上に広げると、設定のパネルは mcpInfo を読み直した新しい値で描かれる", async () => {
    const viewport = stubViewport(600);
    const { api } = await boot();
    click("launcher:settings");
    await sleep(20);
    click(UI_MARKS.panelClose);
    await flush();
    api.mcp.current = NEXT_MCP;
    viewport.resize(WIDE_WIDTH);
    await sleep(20);
    expect({ url: mcpUrl(), opened: openedPanel() }).toEqual({ url: NEXT_MCP.url, opened: "settings" });
  });

  it("tw-pane-reopen-settings: 畳んで開き直すと、前回の郵便番号の検索の結果の表示が消える", async () => {
    stubViewport(WIDE_WIDTH);
    await boot();
    click(tab("settings"));
    await sleep(20);
    fill(mark<HTMLInputElement>(UI_MARKS.postalInput), "12");
    mark<HTMLInputElement>(UI_MARKS.postalInput)?.form?.requestSubmit();
    await flush();
    const shown = text(UI_MARKS.postalStatus);
    await collapseAndExpand();
    expect({ shown, after: text(UI_MARKS.postalStatus) }).toEqual({ shown: UI_MESSAGES.postalInvalid, after: "" });
  });

  it("tw-pane-shrink: Orca 未接続でチャットの案内を出したまま幅 600 に縮めると、パネルは閉じる。ニュースはシートとして残る", async () => {
    const viewport = stubViewport(WIDE_WIDTH);
    await boot({ link: "disconnected" });
    click(tab("chat"));
    await flush();
    const offline = countOf(UI_MARKS.chatOffline);
    viewport.resize(600);
    await flush();
    const chat = { panels: countOf(UI_MARKS.panel), orcaMarks: marks().filter((name) => orcaMarks.includes(name)) };
    viewport.resize(WIDE_WIDTH);
    await flush();
    click(tab("news"));
    await flush();
    viewport.resize(600);
    await flush();
    expect({ offline, chat, news: { opened: openedPanel(), backdrop: countOf(UI_MARKS.panelBackdrop) } }).toEqual({
      offline: 1,
      chat: { panels: 0, orcaMarks: [] },
      news: { opened: "news", backdrop: 1 },
    });
  });

  it("tw-pane-collapse-while-opening: 設定のタブを押して mcpInfo の返りを待っている間に畳むと、返りの後もペインは畳んだままでパネルは 0", async () => {
    stubViewport(WIDE_WIDTH);
    const { api } = await boot();
    const pending = gate();
    api.gates.set("mcp-info", pending.promise);
    click(tab("settings"));
    await flush();
    click(UI_MARKS.paneToggle);
    await flush();
    pending.open();
    await sleep(20);
    expect({ panels: countOf(UI_MARKS.panel), pane: paneState() }).toEqual({ panels: 0, pane: "closed" });
  });
});
