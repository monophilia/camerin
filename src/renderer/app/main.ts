import { EMPTY_STORE, HUD_LAYOUT, LAUNCHER_ITEMS, PANE_STATE, PANE_TAB_IDS, STAGE_STATE, UI_ATTRIBUTE, UI_MARKS, UI_MESSAGES } from "../../contract/types";
import type {
  AudioPort,
  ConnectionConfig,
  ConnectionFailure,
  McpInfo,
  OrcaLinkState,
  PanelId,
  PanelLayout,
  PlaceCandidate,
  PlatformPort,
  PostalFailure,
  PresenceMode,
  PresenceNotice,
  RelayConnectionState,
  RelayFailure,
  Result,
  RoomApi,
  Settings,
  SettingsTabId,
  SpeechPayload,
  SpeechTrigger,
  StageBootFailure,
  StageHandles,
  StageModelSource,
  StoreData,
  StoreFailure,
  StoreMutation,
  TtsInstallStatus,
} from "../../contract/types";
import { APP_DISPLAY_NAME } from "../../shared/app-identity";
import { sameModel } from "../../shared/model/active";
import { normalizePostal } from "../../shared/postal";
import { createChatBar } from "../hud/chat-bar";
import { createItemStack } from "../hud/item-stack";
import { createLauncher } from "../hud/launcher";
import { refreshTtsInstall, renderLocalPanel, settlePostal, syncSettingsPanel, VOICE_ENABLED_FIELD } from "../hud/panels-local";
import type { LocalPanelActions, LocalPanelContent, PostalSearch, VoiceTestState } from "../hud/panels-local";
import { renderChatOffline, renderOrcaPanel } from "../hud/panels-orca";
import type { OrcaPanelActions } from "../hud/panels-orca";
import { parseFeed } from "../hud/rss";
import { createHudShell } from "../hud/shell";
import { createWeatherWidget } from "../hud/weather-widget";
import { createWorkspacePane } from "../hud/workspace-pane";
import { createCharacterRuntime } from "./character-runtime";
import type { CharacterRuntime } from "./character-runtime";
import { createModelSession } from "./model-session";
import { capturePanelState, restorePanelState, withoutDrafts } from "./panel-state";
import type { PanelState } from "./panel-state";
import { createPresenceSession } from "./presence-session";
import { createWeatherSession } from "./weather-session";

export type BootDeps = {
  readonly api: RoomApi;
  readonly platform: PlatformPort;
  reconnect(): Promise<void>;
  readonly canvas: HTMLElement;
  readonly hudRoot: HTMLElement;
  readonly audio: AudioPort;
  readonly rng: () => number;
  readonly clock: () => Date;
  readonly timers: { set(callback: () => void, ms: number): number; clear(handle: number): void };
  bootStage(model: StageModelSource): Promise<Result<StageHandles, StageBootFailure>>;
  readonly setBackground: (url: string) => void;
};

const NO_MCP: McpInfo = { state: "disabled", url: "", token: "" };

const TTS_UNREAD: TtsInstallStatus = { phase: "absent", receivedBytes: 0, totalBytes: 0, failure: null, installedPaths: null };

const LABELS = {
  orcaMissing: "Orca.app が見つかりませんでした。設定でパスを確かめてください。",
  storeFailed: "保存できませんでした。",
} as const;

const POSTAL_IDLE: PostalSearch = { phase: "idle" };
const POSTAL_SEARCHING: PostalSearch = { phase: "searching" };
const POSTAL_LOOKUP_THREW: Result<readonly PlaceCandidate[], PostalFailure | RelayFailure> = { ok: false, code: "postal-network" };
const VOICE_TEST_IDLE: VoiceTestState = { phase: "idle" };
const VOICE_TEST_RUNNING: VoiceTestState = { phase: "running" };
const VOICE_TEST_UNAVAILABLE: VoiceTestState = { phase: "unavailable" };

const LOCKED_CONNECTIONS: readonly RelayConnectionState[] = ["not-configured", "unauthorized"];
const CONNECTION_READ_THREW: Result<ConnectionConfig | null, ConnectionFailure> = { ok: false, code: "connection-io" };
const CONNECTION_SAVE_THREW: Result<true, ConnectionFailure> = { ok: false, code: "connection-io" };

const isOrcaPanel = (panel: PanelId): boolean => LAUNCHER_ITEMS[panel].group === "orca";

const unreadNotices = (store: StoreData): number => store.orca.notices.filter((notice) => !notice.read).length;

const mcpSettingsChanged = (before: StoreData, after: StoreData): boolean =>
  before.settings.mcp.enabled !== after.settings.mcp.enabled;

const showAppTitle = (doc: Document): void => {
  const element = doc.head.querySelector("title") ?? doc.head.appendChild(doc.createElement("title"));
  element.replaceChildren(doc.createTextNode(APP_DISPLAY_NAME));
};

export const bootRenderer = async (deps: BootDeps): Promise<void> => {
  const { api, platform } = deps;
  showAppTitle(deps.hudRoot.ownerDocument);
  const store: { current: StoreData } = { current: EMPTY_STORE };
  const link: { current: OrcaLinkState } = { current: "disconnected" };
  const mcp: { current: McpInfo } = { current: NO_MCP };
  const selectedChat: { current: string | null } = { current: null };
  const selectedNotice: { current: string | null } = { current: null };
  const noticeDetailOpen = { current: false };
  const selectedNews: { current: string | null } = { current: null };
  const newsDetailOpen = { current: false };
  const narrowQuery = typeof window.matchMedia === "function" ? window.matchMedia(`(max-width: ${HUD_LAYOUT.narrowBelowPx - 1}px)`) : null;
  const isNarrow = (): boolean => narrowQuery?.matches ?? false;
  const splitQuery = typeof window.matchMedia === "function" ? window.matchMedia(`(min-width: ${HUD_LAYOUT.workspacePane.splitMinPx}px)`) : null;
  const wide = (): boolean => !isNarrow();
  const layout = (): PanelLayout => {
    if (isNarrow()) return "sheet";
    return splitQuery?.matches === false ? "stacked" : "split";
  };
  const paneTab: { current: PanelId } = { current: "news" };
  const paneCollapsed = { current: false };
  const drawnLayout: { current: PanelLayout | null } = { current: null };
  const chatDetailOpen = { current: false };
  const stageWidth = (): number => (wide() && !paneCollapsed.current ? window.innerWidth / 2 : window.innerWidth);
  const watchedChat: { current: string | null } = { current: null };
  const ttsInstall: { current: TtsInstallStatus } = { current: TTS_UNREAD };
  const ttsConsent = { current: false };
  const postal: { current: PostalSearch } = { current: POSTAL_IDLE };
  const postalTicket = { current: 0 };
  const settingsTab: { current: SettingsTabId } = { current: "weather" };
  const voiceTest: { current: VoiceTestState } = { current: VOICE_TEST_IDLE };
  const voiceTestTicket = { current: 0 };
  const character: { current: CharacterRuntime | null } = { current: null };
  const openTicket = { current: 0 };
  const redrawTicket = { current: 0 };
  const staleDrafts: { current: ReadonlySet<string> } = { current: new Set() };
  const composing: { current: HTMLElement | null } = { current: null };
  const redrawDeferred = { current: false };
  const stage: { current: StageHandles | null } = { current: null };
  const runtimeStage: { current: StageHandles | null } = { current: null };
  const stageBoot: { current: Promise<boolean> | null } = { current: null };
  const loadTicket = { current: 0 };
  const bottomInset = { current: 0 };
  const stackHeight = { current: 0 };
  const chatBarObserved = { current: false };
  const presenceMode: { current: PresenceMode } = { current: "hidden" };
  const hudReady = { current: false };
  const live = { current: false };
  const earlyPushes: { current: readonly SpeechPayload[] } = { current: [] };
  const pendingModelNotice: { current: string | null } = { current: null };
  const modelNoticeCount = { current: 0 };
  const inFlight = new Map<string, Promise<boolean>>();
  const sendingChats: { current: ReadonlySet<string> } = { current: new Set() };
  const connection: { current: RelayConnectionState } = { current: "connecting" };
  const connectionConfig: { current: ConnectionConfig | null } = { current: null };
  const connectionReadFailure: { current: ConnectionFailure | null } = { current: null };
  const connectionSaveFailure: { current: ConnectionFailure | null } = { current: null };
  const openSeen = { current: false };
  const liveStarted = { current: false };
  const rereadOnOpen = { current: false };
  const connectionEpoch = { current: 0 };
  const pushedStore: { current: StoreData | null } = { current: null };
  const pushedLink: { current: OrcaLinkState } = { current: "disconnected" };
  const backgroundUrl: { current: string | null } = { current: null };
  const backgroundTicket = { current: 0 };

  const sameConnection = (epoch: number): boolean => epoch === connectionEpoch.current;

  const presence = createPresenceSession({
    platform,
    api,
    doc: deps.hudRoot.ownerDocument,
    now: () => deps.clock().getTime(),
    onNotice: (notice) => {
      if (live.current) applyPresence(notice);
    },
  });

  const shell = createHudShell(deps.hudRoot, deps.clock);
  shell.setWidth(stageWidth());

  const requestSpeech = (trigger: SpeechTrigger): void => {
    character.current?.requestSpeech(trigger);
  };

  const announce = (text: string): void => {
    const runtime = character.current;
    if (runtime === null) {
      shell.setBubble(text, false);
      return;
    }
    runtime.announce(text);
  };

  const pushModelNotice = (): void => {
    const runtime = character.current;
    const text = pendingModelNotice.current;
    if (runtime === null || text === null || presenceMode.current === "hidden") return;
    pendingModelNotice.current = null;
    modelNoticeCount.current += 1;
    runtime.pushSpeech({
      utteranceId: `model-notice:${modelNoticeCount.current}`,
      text,
      expression: "neutral",
      origin: "fixed",
      wav: null,
      timeline: null,
      voiceStatus: "muted",
    });
  };

  const notifyModel = (text: string): void => {
    if (live.current && presenceMode.current !== "hidden") {
      announce(text);
      return;
    }
    pendingModelNotice.current = text;
  };

  const clearSceneFailed = (): void => {
    if (pendingModelNotice.current === UI_MESSAGES.sceneFailed) pendingModelNotice.current = null;
    const bubble = deps.hudRoot.querySelector(`[${UI_ATTRIBUTE}="${UI_MARKS.bubble}"]`);
    if (bubble?.textContent === UI_MESSAGES.sceneFailed) shell.setBubble("", false);
  };

  const mountRuntime = (handles: StageHandles | null): CharacterRuntime => {
    const runtime = createCharacterRuntime(handles, {
      canvas: deps.canvas,
      audio: deps.audio,
      rng: deps.rng,
      bubble: (text, speaking) => shell.setBubble(text, speaking),
      volume: () => store.current.settings.voice.volume,
      fetchSpeech,
      instantText: platform.kind === "web",
    });
    character.current = runtime;
    return runtime;
  };

  const currentRuntime = (): CharacterRuntime => character.current ?? mountRuntime(null);

  const bindRuntime = (handles: StageHandles): void => {
    if (runtimeStage.current === handles) return;
    runtimeStage.current = handles;
    character.current?.stop();
    const runtime = mountRuntime(handles);
    if (!live.current) return;
    runtime.applyPresence(presence.current());
    runtime.start();
  };

  const bootFrom = async (source: StageModelSource): Promise<boolean> => {
    const booted = await deps.bootStage(source);
    if (!booted.ok) return false;
    stage.current = booted.value;
    booted.value.setFraming(store.current.settings.display.framing);
    booted.value.setBottomInset(bottomInset.current);
    return true;
  };

  const readModel = async (source: StageModelSource): Promise<boolean> => {
    const running = stage.current;
    if (running !== null) return (await running.loadModel(source)).ok;
    const booting = bootFrom(source);
    stageBoot.current = booting;
    try {
      return await booting;
    } finally {
      if (stageBoot.current === booting) stageBoot.current = null;
    }
  };

  const loadModelSource = async (source: StageModelSource): Promise<boolean> => {
    loadTicket.current += 1;
    const mine = loadTicket.current;
    const booting = stageBoot.current;
    if (booting !== null) await booting.catch(() => false);
    if (mine !== loadTicket.current) return false;
    const loaded = await readModel(source);
    const shown = stage.current;
    if (!loaded || mine !== loadTicket.current || shown === null) return false;
    bindRuntime(shown);
    return true;
  };

  const showBackground = async (path: string): Promise<void> => {
    backgroundTicket.current += 1;
    const mine = backgroundTicket.current;
    const reply = await api.fetchAsset(path).catch(() => null);
    if (mine !== backgroundTicket.current || reply === null || !reply.ok) return;
    const previous = backgroundUrl.current;
    const next = URL.createObjectURL(reply.value);
    backgroundUrl.current = next;
    deps.setBackground(next);
    if (previous !== null) URL.revokeObjectURL(previous);
  };

  const send = async (mutation: StoreMutation): Promise<Result<StoreData, StoreFailure | RelayFailure>> => {
    const reply = await api.storeMutate(mutation);
    if (!reply.ok && reply.code === "store-io") announce(LABELS.storeFailed);
    return reply;
  };

  const mutate = (mutation: StoreMutation): void => {
    void send(mutation);
  };

  const delivered = async (request: Promise<{ readonly ok: boolean }>, failure: string): Promise<boolean> => {
    const accepted = await request.then(
      (reply) => reply.ok,
      () => false,
    );
    if (!accepted) announce(failure);
    return accepted;
  };

  const deliveredOnce = (key: string, request: () => Promise<{ readonly ok: boolean }>, failure: string): Promise<boolean> => {
    const running = inFlight.get(key);
    if (running !== undefined) return running;
    const started = delivered(request(), failure).finally(() => {
      inFlight.delete(key);
    });
    inFlight.set(key, started);
    return started;
  };

  const fetchSpeech = async (trigger: SpeechTrigger): Promise<SpeechPayload | null> => {
    try {
      const reply = await api.speechRequest(trigger);
      return reply.ok ? reply.value : null;
    } catch {
      return null;
    }
  };

  const readMcp = async (): Promise<McpInfo> => {
    try {
      const reply = await api.mcpInfo();
      return reply.ok ? reply.value : NO_MCP;
    } catch {
      return NO_MCP;
    }
  };

  const loadMcp = async (): Promise<void> => {
    const epoch = connectionEpoch.current;
    const info = await readMcp();
    if (sameConnection(epoch)) mcp.current = info;
  };

  const loadTtsInstall = async (): Promise<void> => {
    try {
      const reply = await api.ttsInstallStatus();
      if (reply.ok) ttsInstall.current = reply.value;
    } catch {
      return;
    }
  };

  const loadConnection = async (): Promise<void> => {
    const read = await platform.loadConnection().catch(() => CONNECTION_READ_THREW);
    connectionConfig.current = read.ok ? read.value : null;
    connectionReadFailure.current = read.ok ? null : read.code;
  };

  const connectionFailure = (): ConnectionFailure | null => {
    const localFailed = connectionConfig.current?.mode === "local" && connection.current === "not-configured";
    return connectionSaveFailure.current ?? connectionReadFailure.current ?? (localFailed ? "local-relay-failed" : null);
  };

  const refreshNews = async (): Promise<void> => {
    const epoch = connectionEpoch.current;
    try {
      const feeds = await api.newsRaw();
      const items = feeds.ok && sameConnection(epoch) ? feeds.value.flatMap((feed) => parseFeed(feed)) : [];
      if (items.length > 0) mutate({ op: "news.ingest-rss", items });
    } catch {
      return;
    }
  };

  const openOrca = async (): Promise<void> => {
    try {
      const reply = await platform.openOrcaApp(store.current.settings.orca.appPath);
      if (!reply.ok) announce(LABELS.orcaMissing);
    } catch {
      return;
    }
  };

  const sendChat = async (chatId: string, text: string): Promise<boolean> => {
    sendingChats.current = new Set([...sendingChats.current, chatId]);
    refreshChatBar();
    const sent = await deliveredOnce(`chat:${chatId}`, () => api.orcaSendChat({ chatId, text }), UI_MESSAGES.chatSendFailed);
    sendingChats.current = new Set([...sendingChats.current].filter((id) => id !== chatId));
    staleDrafts.current = sent ? new Set([...staleDrafts.current, UI_MARKS.chatPaneInput]) : staleDrafts.current;
    refreshChatBar();
    redrawChat();
    return sent;
  };

  const prepare = (panel: PanelId): Promise<void> => {
    if (panel === "settings") return loadMcp();
    return Promise.resolve();
  };

  const panelFrame = (): HTMLElement | null =>
    deps.hudRoot.querySelector<HTMLElement>(`[${UI_ATTRIBUTE}="${UI_MARKS.panel}"]`);

  const syncWatch = (): void => {
    const wanted = shell.openedPanel() === "chat" ? selectedChat.current : null;
    if (wanted === watchedChat.current) return;
    watchedChat.current = wanted;
    api.sendWatch(wanted);
  };
  shell.onPanelClosed(syncWatch);

  const localActions: LocalPanelActions = {
    mutate,
    sendTodo: (request) =>
      deliveredOnce(`todo:${request.todoId}`, () => api.orcaSendTodo(request), UI_MESSAGES.todoSendFailed),
    requestSpeech,
    regenerateToken: async () => {
      const epoch = connectionEpoch.current;
      const renewed = await api.mcpRegenerateToken();
      mcp.current = renewed.ok && sameConnection(epoch) ? renewed.value : mcp.current;
      return mcp.current;
    },
    copyText: (text) => {
      void platform.copyText(text);
    },
    hideWindow: () => {
      presence.close();
    },
    lookupPostal: (input) => {
      void lookupPostal(input);
    },
    savePlace: (weather) => {
      void savePlace(weather);
    },
    ttsInstallStart: () => {
      void api.ttsInstallStart().catch(() => undefined);
    },
    ttsInstallCancel: () => {
      void api.ttsInstallCancel().catch(() => undefined);
    },
    ttsInstallRemove: () => {
      void api.ttsInstallRemove().catch(() => undefined);
    },
    setTtsConsent: (consent) => {
      ttsConsent.current = consent;
    },
    selectModel: (model) => {
      mutate({
        op: "settings.update",
        settings: { ...store.current.settings, display: { ...store.current.settings.display, model } },
      });
    },
    reloadModels: () => {
      if (liveStarted.current) void session.apply(store.current.settings.display.model, true);
    },
    openModelFolder: () => {
      void delivered(platform.openModelsFolder(), UI_MESSAGES.modelFolderFailed);
    },
    selectNews: (id) => {
      selectedNews.current = id ?? selectedNews.current;
      newsDetailOpen.current = id !== null && layout() !== "split";
      redrawOpenPanel();
    },
    reactNews: (id) => {
      requestSpeech({ kind: "news-reaction", newsId: id });
    },
    openNewsLink: (url) => {
      void delivered(platform.openExternal(url), UI_MESSAGES.newsOpenFailed);
    },
    selectSettingsTab: (tab) => {
      settingsTab.current = tab;
    },
    testVoice: (voice) => {
      void testVoice(voice);
    },
    saveConnection: (config) => {
      void saveConnection(config);
    },
  };

  const orcaActions: OrcaPanelActions = {
    mutate,
    openOrca: () => {
      void openOrca();
    },
    selectChat: (chatId) => {
      selectedChat.current = chatId;
      chatDetailOpen.current = layout() === "stacked";
      refreshChatBar();
      syncWatch();
      redrawOpenPanel();
    },
    sendChat,
    selectNotice: (id) => {
      selectedNotice.current = id;
      noticeDetailOpen.current = id !== null && layout() !== "split";
      redrawOpenPanel();
    },
    closeDetail: () => {
      noticeDetailOpen.current = false;
      redrawOpenPanel();
    },
    closeChatDetail: () => {
      chatDetailOpen.current = false;
      redrawOpenPanel();
    },
    openSettings: (tab) => {
      settingsTab.current = tab;
      void openFromLauncher("settings");
    },
  };

  const contentOf = (panel: PanelId): LocalPanelContent => {
    if (panel === "chat" && wide() && link.current !== "connected") return { heading: null, body: renderChatOffline(orcaActions) };
    return isOrcaPanel(panel)
      ? {
          heading: null,
          body: renderOrcaPanel(
            panel,
            {
              store: store.current,
              selectedChatId: selectedChat.current,
              layout: layout(),
              chatDetailOpen: chatDetailOpen.current,
              selectedNoticeId: selectedNotice.current,
              noticeDetailOpen: noticeDetailOpen.current,
              canOpenOrca: platform.capabilities().openOrcaApp,
              sendingChatIds: sendingChats.current,
            },
            orcaActions,
          ),
        }
      : renderLocalPanel(
          panel,
          {
            store: store.current,
            now: deps.clock(),
            mcp: mcp.current,
            link: link.current,
            ttsInstall: ttsInstall.current,
            ttsConsent: ttsConsent.current,
            postal: postal.current,
            models: { catalog: session.catalog(), active: session.active(), reloading: session.reloading() },
            canOpenModelsFolder: platform.capabilities().openModelsFolder,
            canHideWindow: platform.capabilities().windowControl,
            layout: layout(),
            selectedNewsId: selectedNews.current,
            newsDetailOpen: newsDetailOpen.current,
            settingsTab: settingsTab.current,
            voiceTest: voiceTest.current,
            connection: {
              config: connectionConfig.current,
              state: connection.current,
              localSupported: platform.capabilities().localRelay,
              error: connectionFailure(),
            },
          },
          localActions,
        );
  };

  const isComposing = (): boolean => {
    const field = composing.current;
    return field !== null && field.isConnected && panelFrame()?.contains(field) === true;
  };

  const draw = (panel: PanelId, kept: PanelState | null): void => {
    redrawDeferred.current = false;
    staleDrafts.current = new Set();
    const content = contentOf(panel);
    drawnLayout.current = layout();
    shell.openPanel(panel, content.body, content.heading, wide() ? pane.slot : null);
    paneTab.current = panel;
    const frame = panelFrame();
    if (kept !== null && frame !== null) restorePanelState(frame, kept);
    if (panel === "settings" && frame !== null) syncSettingsPanel(frame);
    syncWatch();
    syncPane();
  };

  const redrawOpenPanel = (): void => {
    const panel = shell.openedPanel();
    if (panel === null) return;
    const frame = panelFrame();
    draw(panel, frame === null ? null : withoutDrafts(capturePanelState(frame), staleDrafts.current));
  };

  const redrawForStore = async (refetchMcp: boolean): Promise<void> => {
    const panel = shell.openedPanel();
    if (panel === null) return;
    redrawTicket.current += 1;
    const mine = redrawTicket.current;
    if (panel === "settings" && refetchMcp) await loadMcp();
    if (mine !== redrawTicket.current || shell.openedPanel() !== panel) return;
    if (isComposing()) {
      redrawDeferred.current = true;
      return;
    }
    redrawOpenPanel();
  };

  const redrawSettings = (): void => {
    if (shell.openedPanel() === "settings") void redrawForStore(false);
  };

  const redrawChat = (): void => {
    if (shell.openedPanel() === "chat") void redrawForStore(false);
  };

  const showPostal = (next: PostalSearch): void => {
    postal.current = next;
    redrawSettings();
  };

  const resetPostal = (): void => {
    postalTicket.current += 1;
    postal.current = POSTAL_IDLE;
  };

  const savePlace = async (weather: Settings["weather"]): Promise<void> => {
    const reply = await send({ op: "settings.update", settings: { ...store.current.settings, weather } });
    if (!reply.ok) return;
    resetPostal();
    redrawSettings();
  };

  const resetVoiceTest = (): void => {
    voiceTestTicket.current += 1;
    voiceTest.current = VOICE_TEST_IDLE;
  };

  const playedOutcome = (payload: SpeechPayload, engine: Settings["voice"]["engine"]): VoiceTestState => {
    const runtime = character.current;
    if (runtime === null) return VOICE_TEST_UNAVAILABLE;
    runtime.playSpeech(payload);
    return { phase: "played", engine };
  };

  const voiceTestOutcome = (payload: SpeechPayload | null, engine: Settings["voice"]["engine"]): VoiceTestState => {
    if (payload === null) return VOICE_TEST_UNAVAILABLE;
    switch (payload.voiceStatus) {
      case "audio":
        return playedOutcome(payload, engine);
      case "muted":
        return { phase: "muted" };
      case "unavailable":
        return VOICE_TEST_UNAVAILABLE;
    }
  };

  const testVoice = async (voice: Settings["voice"]): Promise<void> => {
    voiceTestTicket.current += 1;
    const mine = voiceTestTicket.current;
    const settle = (next: VoiceTestState): void => {
      if (mine !== voiceTestTicket.current) return;
      voiceTest.current = next;
      redrawSettings();
    };
    settle(VOICE_TEST_RUNNING);
    const saved = await send({ op: "settings.update", settings: { ...store.current.settings, voice } }).then(
      (reply) => reply.ok,
      () => false,
    );
    if (!saved) {
      settle({ phase: "save-failed" });
      return;
    }
    const payload = await fetchSpeech({ kind: "voice-test" });
    if (mine !== voiceTestTicket.current) return;
    settle(voiceTestOutcome(payload, voice.engine));
  };

  const toggleVoice = (): void => {
    const settings = store.current.settings;
    void send({ op: "settings.update", settings: { ...settings, voice: { ...settings.voice, enabled: !settings.voice.enabled } } }).catch(() => undefined);
  };

  const lookupPostal = async (input: string): Promise<void> => {
    postalTicket.current += 1;
    const mine = postalTicket.current;
    const normalized = normalizePostal(input);
    if (!normalized.ok) {
      showPostal({ phase: "failed", code: normalized.code });
      return;
    }
    showPostal(POSTAL_SEARCHING);
    const result = await api.placeLookupPostal({ postal: normalized.value }).catch(() => POSTAL_LOOKUP_THREW);
    if (mine !== postalTicket.current) return;
    const outcome = settlePostal(result);
    showPostal(outcome.search);
    if (outcome.save !== null) void savePlace(outcome.save);
  };

  const saveConnection = async (config: ConnectionConfig): Promise<void> => {
    const saved = await platform.saveConnection(config).catch(() => CONNECTION_SAVE_THREW);
    connectionSaveFailure.current = saved.ok ? null : saved.code;
    if (saved.ok) {
      await loadConnection();
      connectionEpoch.current += 1;
      rereadOnOpen.current = true;
      resetPostal();
      await deps.reconnect().catch(() => undefined);
    }
    redrawSettings();
  };

  const locked = (): boolean => LOCKED_CONNECTIONS.includes(connection.current);

  const canOpen = (panel: PanelId): boolean =>
    !locked() && (!isOrcaPanel(panel) || link.current === "connected" || (wide() && panel === "chat"));

  const paneTabs = (): readonly PanelId[] =>
    link.current === "connected" ? PANE_TAB_IDS : PANE_TAB_IDS.filter((panel) => panel !== "notices" && panel !== "tasks");

  const syncPane = (): void => {
    if (shell.openedPanel() !== null && drawnLayout.current !== layout()) {
      redrawOpenPanel();
      return;
    }
    deps.hudRoot.ownerDocument.documentElement.setAttribute(PANE_STATE.attribute, paneCollapsed.current ? PANE_STATE.closed : PANE_STATE.open);
    pane.setOpen(!paneCollapsed.current);
    pane.setTabs({ tabs: paneTabs(), selected: wide() ? shell.openedPanel() : null, locked: locked() });
    shell.setWidth(stageWidth());
  };

  const paneIsEmpty = (): boolean => wide() && !paneCollapsed.current && shell.openedPanel() === null;

  const resetPanelState = (): void => {
    widget.closePopover();
    ttsConsent.current = false;
    newsDetailOpen.current = false;
    noticeDetailOpen.current = false;
    chatDetailOpen.current = false;
    connectionSaveFailure.current = null;
    resetPostal();
    resetVoiceTest();
  };

  const drawPaneTab = (panel: PanelId): void => {
    resetPanelState();
    draw(panel, null);
    if (panel === "news") void refreshNews();
    if (panel === "notices" && unreadNotices(store.current) > 0) mutate({ op: "notice.read-all" });
  };

  const drawPaneTabAfterPrepare = async (panel: PanelId): Promise<void> => {
    openTicket.current += 1;
    const mine = openTicket.current;
    await prepare(panel);
    if (mine !== openTicket.current || !paneIsEmpty()) return;
    drawPaneTab(panel);
  };

  const showPaneTab = (): void => {
    if (!paneIsEmpty()) return;
    const panel = canOpen(paneTab.current) ? paneTab.current : "news";
    if (panel === "settings") {
      void drawPaneTabAfterPrepare(panel);
      return;
    }
    drawPaneTab(panel);
  };

  const togglePane = (): void => {
    openTicket.current += 1;
    if (paneCollapsed.current) {
      paneCollapsed.current = false;
      showPaneTab();
      syncPane();
      return;
    }
    paneCollapsed.current = true;
    shell.closePanel();
    syncPane();
  };

  const openFromLauncher = async (panel: PanelId): Promise<void> => {
    if (!canOpen(panel)) return;
    openTicket.current += 1;
    const mine = openTicket.current;
    if (shell.openedPanel() === panel && wide()) return;
    if (shell.openedPanel() === panel) {
      shell.closePanel();
      return;
    }
    await prepare(panel);
    if (mine !== openTicket.current || !canOpen(panel)) return;
    paneCollapsed.current = false;
    resetPanelState();
    draw(panel, null);
    if (panel === "notices" && unreadNotices(store.current) > 0) mutate({ op: "notice.read-all" });
    requestSpeech({ kind: "panel-open", panel });
    if (panel === "news") await refreshNews();
  };

  deps.hudRoot.addEventListener("compositionstart", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || panelFrame()?.contains(target) !== true) return;
    composing.current = target;
  });

  deps.hudRoot.addEventListener("compositionend", () => {
    composing.current = null;
    if (!redrawDeferred.current) return;
    redrawDeferred.current = false;
    void redrawForStore(false);
  });

  const applyInsets = (): void => {
    const bar = chatBar.height();
    const barInset = bar > 0 ? bar + HUD_LAYOUT.chatBar.bottomPx + HUD_LAYOUT.chatBar.gapPx : 0;
    const lift = stackHeight.current > 0 ? barInset + stackHeight.current : 0;
    const root = deps.hudRoot.ownerDocument.documentElement.style;
    root.setProperty("--bar-inset", `${barInset}px`);
    root.setProperty("--fab-lift", `${lift}px`);
    bottomInset.current = barInset + stackHeight.current;
    stage.current?.setBottomInset(bottomInset.current);
  };

  const barResize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => applyInsets());

  const refreshChatBar = (): void => {
    chatBar.update({
      connected: link.current === "connected" && isNarrow(),
      chats: store.current.orca.chats,
      selectedChatId: selectedChat.current,
      sendingChatIds: sendingChats.current,
    });
    const bar = deps.hudRoot.querySelector(`[${UI_ATTRIBUTE}="${UI_MARKS.chatBar}"]`);
    if (bar !== null && !chatBarObserved.current) {
      barResize?.observe(bar);
      chatBarObserved.current = true;
    }
    applyInsets();
  };

  const applyStore = (next: StoreData): void => {
    const previous = store.current;
    store.current = next;
    const before = previous.settings.voice;
    const after = next.settings.voice;
    const stale = [...(before.engine === after.engine ? [] : [UI_MARKS.ttsEngineSelect]), ...(before.enabled === after.enabled ? [] : [VOICE_ENABLED_FIELD])];
    staleDrafts.current = stale.length === 0 ? staleDrafts.current : new Set([...staleDrafts.current, ...stale]);
    shell.setVoiceEnabled(after.enabled);
    if (before.enabled && !after.enabled) character.current?.stopSpeech();
    weatherSession.setPlace(next.settings.weather);
    stage.current?.setFraming(next.settings.display.framing);
    if (liveStarted.current && !sameModel(previous.settings.display.model, next.settings.display.model)) {
      void session.apply(next.settings.display.model, false);
    }
    refreshChatBar();
    itemStack.render(next.orca, link.current);
    launcher.setBadge(unreadNotices(next));
    pane.setBadge(unreadNotices(next));
    presence.updateTray(next, link.current);
    void redrawForStore(mcpSettingsChanged(previous, next));
  };

  const applyLink = (state: OrcaLinkState): void => {
    link.current = state;
    if (state === "disconnected") selectedChat.current = null;
    presence.updateTray(store.current, state);
    launcher.setLink(state);
    refreshChatBar();
    itemStack.render(store.current.orca, state);
    followLink(state, shell.openedPanel());
    syncPane();
    if (shell.openedPanel() === "todo") void redrawForStore(false);
    syncWatch();
  };

  const followLink = (state: OrcaLinkState, opened: PanelId | null): void => {
    if (opened === null || !isOrcaPanel(opened)) return;
    if (!wide() && state === "disconnected") {
      shell.closePanel();
      return;
    }
    if (!wide()) return;
    if (state === "disconnected" && opened !== "chat") {
      draw("chat", null);
      return;
    }
    if (opened === "chat") redrawOpenPanel();
  };

  const syncWeatherVisibility = (): void => {
    weatherSession.setVisible(presenceMode.current !== "hidden" && deps.hudRoot.ownerDocument.visibilityState === "visible");
  };

  const applyPresence = (notice: PresenceNotice): void => {
    presenceMode.current = notice.mode;
    character.current?.applyPresence(notice);
    pushModelNotice();
    syncWeatherVisibility();
  };

  const banner = deps.hudRoot.ownerDocument.createElement("div");
  banner.setAttribute(UI_ATTRIBUTE, UI_MARKS.relayBanner);
  banner.setAttribute("role", "status");

  const syncBanner = (): void => {
    const state = connection.current;
    if (state === "open") {
      banner.remove();
      return;
    }
    const message = state === "unauthorized" ? UI_MESSAGES.relayUnauthorized : UI_MESSAGES.relayDisconnected;
    banner.replaceChildren(banner.ownerDocument.createTextNode(message));
    if (!banner.isConnected) deps.hudRoot.prepend(banner);
  };

  const holdConnectionTab = (): void => {
    if (!locked()) return;
    launcher.close();
    widget.closePopover();
    settingsTab.current = "connection";
    paneCollapsed.current = false;
    draw("settings", null);
  };

  const rereadOpenPanel = (): Promise<void> => {
    switch (shell.openedPanel()) {
      case "settings":
        return redrawForStore(true);
      case "news":
        return refreshNews();
      default:
        return Promise.resolve();
    }
  };

  const sendClientReady = async (): Promise<OrcaLinkState | null> => {
    const epoch = connectionEpoch.current;
    const ready = await api.clientReady().catch(() => null);
    if (!sameConnection(epoch)) return null;
    return ready !== null && ready.ok ? ready.value.link : pushedLink.current;
  };

  const goLive = async (): Promise<void> => {
    if (liveStarted.current) return;
    liveStarted.current = true;
    rereadOnOpen.current = false;
    void rereadOpenPanel();
    const started = await session.apply(store.current.settings.display.model, false);
    currentRuntime();
    if (started === "failed") {
      deps.canvas.setAttribute(STAGE_STATE.attribute, STAGE_STATE.failed);
      shell.setBubble(UI_MESSAGES.sceneFailed, false);
    }
    applyLink((await sendClientReady()) ?? pushedLink.current);
    applyPresence(presence.current());
    const runtime = currentRuntime();
    runtime.start();
    live.current = true;
    pushModelNotice();
    for (const payload of earlyPushes.current) runtime.pushSpeech(payload);
    earlyPushes.current = [];
  };

  const rereadAfterSave = async (): Promise<void> => {
    rereadOnOpen.current = false;
    void rereadOpenPanel();
    await session.refresh(store.current.settings.display.model);
    const ready = await sendClientReady();
    if (ready !== null) applyLink(ready);
  };

  const applyOpen = (): Promise<void> => {
    if (!liveStarted.current) return goLive();
    return rereadOnOpen.current && connection.current === "open" ? rereadAfterSave() : Promise.resolve();
  };

  const applyConnection = (): Promise<void> => {
    holdConnectionTab();
    if (!locked()) redrawSettings();
    return openSeen.current ? applyOpen() : Promise.resolve();
  };

  api.onConnectionChanged((state) => {
    connection.current = state;
    if (state === "open") openSeen.current = true;
    syncBanner();
    if (hudReady.current) void applyConnection();
  });
  api.onLinkChanged((state) => {
    pushedLink.current = state;
    if (live.current) applyLink(state);
  });
  api.onStoreChanged((next) => {
    if (hudReady.current) {
      applyStore(next);
      return;
    }
    pushedStore.current = next;
  });
  api.onSpeechPush((payload) => {
    if (live.current) {
      character.current?.pushSpeech(payload);
      return;
    }
    earlyPushes.current = [...earlyPushes.current, payload];
  });
  api.onTtsInstallChanged((status) => {
    ttsInstall.current = status;
    const frame = panelFrame();
    if (frame !== null && shell.openedPanel() === "settings") refreshTtsInstall(frame, status, ttsConsent.current, localActions);
  });

  const [snapshot] = await Promise.all([api.storeSnapshot(), loadTtsInstall(), loadConnection()]);
  store.current = pushedStore.current ?? (snapshot.ok ? snapshot.value : EMPTY_STORE);

  const launcher = createLauncher(deps.hudRoot, {
    onSelect: (panel) => {
      void openFromLauncher(panel);
    },
    onOpen: () => {
      widget.closePopover();
      if (locked()) launcher.close();
    },
  });
  shell.onPanelClosed(holdConnectionTab);
  shell.onPanelClosed(() => {
    if (wide() && !paneCollapsed.current) showPaneTab();
  });

  const pane = createWorkspacePane(deps.hudRoot, {
    onSelect: (panel) => {
      void openFromLauncher(panel);
    },
    onToggle: togglePane,
  });
  window.addEventListener("resize", syncPane);

  const chatBar = createChatBar(deps.hudRoot, {
    onSend: orcaActions.sendChat,
    onOpenChat: () => {
      if (shell.openedPanel() !== "chat") void openFromLauncher("chat");
    },
  });
  narrowQuery?.addEventListener("change", () => {
    refreshChatBar();
    applyInsets();
    const opened = shell.openedPanel();
    if (opened !== null && isOrcaPanel(opened) && !canOpen(opened)) shell.closePanel();
    redrawOpenPanel();
    showPaneTab();
    syncPane();
  });
  splitQuery?.addEventListener("change", () => {
    redrawOpenPanel();
    syncPane();
  });

  const itemStack = createItemStack(deps.hudRoot, {
    answer: (questionId, selected, freeText) =>
      deliveredOnce(`question:${questionId}`, () => api.orcaAnswer({ questionId, selected, freeText }), UI_MESSAGES.answerFailed),
    openOrca: orcaActions.openOrca,
    canOpenOrca: platform.capabilities().openOrcaApp,
    onHeight: (px) => {
      stackHeight.current = px;
      applyInsets();
    },
  });

  const widget = createWeatherWidget(shell.weatherSlot, {
    onRefresh: () => weatherSession.refresh(),
    onRetry: () => weatherSession.retry(),
    onPopoverOpen: () => {
      launcher.close();
      if (weatherSession.current().state !== "loading") requestSpeech({ kind: "weather-open" });
    },
  });
  shell.onTodoToggle(() => {
    void openFromLauncher("todo");
  });
  shell.onVoiceToggle(toggleVoice);

  const weatherSession = createWeatherSession({
    fetch: (refresh) => api.weatherGet(refresh),
    now: () => deps.clock().getTime(),
    setTimer: (callback, ms) => deps.timers.set(callback, ms),
    clearTimer: (handle) => deps.timers.clear(handle),
    onChange: (view) => widget.render(view),
  });

  const session = createModelSession({
    listModels: () => api.modelList(),
    load: loadModelSource,
    setBackground: (path) => {
      void showBackground(path);
    },
    notify: notifyModel,
    onChange: redrawSettings,
    onRecovered: clearSceneFailed,
  });

  deps.hudRoot.ownerDocument.addEventListener("visibilitychange", syncWeatherVisibility);
  hudReady.current = true;
  applyStore(store.current);
  showPaneTab();
  syncPane();
  await applyConnection();
};
