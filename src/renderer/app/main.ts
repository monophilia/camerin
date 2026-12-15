import { EMPTY_STORE, LAUNCHER_ITEMS, UI_ATTRIBUTE, UI_MARKS, UI_MESSAGES } from "../../contract/types";
import type {
  AudioPort,
  IpcFailure,
  McpInfo,
  OrcaLinkState,
  PanelId,
  PreloadApi,
  Result,
  SceneBootFailure,
  SceneHandles,
  SpeechPayload,
  SpeechTrigger,
  StoreData,
  StoreFailure,
  StoreMutation,
  WeatherView,
} from "../../contract/types";
import { APP_DISPLAY_NAME } from "../../shared/app-identity";
import { createItemStack } from "../hud/item-stack";
import { createLauncher } from "../hud/launcher";
import { renderLocalPanel } from "../hud/panels-local";
import type { LocalPanelActions } from "../hud/panels-local";
import { renderOrcaPanel } from "../hud/panels-orca";
import type { OrcaPanelActions } from "../hud/panels-orca";
import { parseFeed } from "../hud/rss";
import { createHudShell } from "../hud/shell";
import { createCharacterRuntime } from "./character-runtime";
import type { CharacterRuntime } from "./character-runtime";
import { capturePanelState, omitPanelFields, restorePanelState } from "./panel-state";
import type { PanelState } from "./panel-state";

export type BootDeps = {
  readonly api: PreloadApi;
  readonly canvas: HTMLElement;
  readonly hudRoot: HTMLElement;
  readonly audio: AudioPort;
  readonly rng: () => number;
  readonly clock: () => Date;
  bootScene(): Promise<Result<SceneHandles, SceneBootFailure>>;
};

const NO_MCP: McpInfo = { state: "disabled", url: "", token: "" };

const LABELS = {
  orcaMissing: "Orca.app が見つかりませんでした。設定でパスを確かめてください。",
  storeFailed: "保存できませんでした。",
} as const;

const CHAT_BOUND_FIELDS: readonly string[] = ["chat-text", "request-chat"];

const SCENE_REJECTED: Result<SceneHandles, SceneBootFailure> = { ok: false, code: "asset-load-failed" };

const isOrcaPanel = (panel: PanelId): boolean => LAUNCHER_ITEMS[panel].group === "orca";

const unreadNotices = (store: StoreData): number => store.orca.notices.filter((notice) => !notice.read).length;

const mcpSettingsChanged = (before: StoreData, after: StoreData): boolean =>
  before.settings.mcp.enabled !== after.settings.mcp.enabled || before.settings.mcp.port !== after.settings.mcp.port;

const showAppTitle = (doc: Document): void => {
  const element = doc.head.querySelector("title") ?? doc.head.appendChild(doc.createElement("title"));
  element.replaceChildren(doc.createTextNode(APP_DISPLAY_NAME));
};

export const bootRenderer = async (deps: BootDeps): Promise<void> => {
  const { api } = deps;
  showAppTitle(deps.hudRoot.ownerDocument);
  const store: { current: StoreData } = { current: EMPTY_STORE };
  const link: { current: OrcaLinkState } = { current: "disconnected" };
  const weather: { current: WeatherView | null } = { current: null };
  const mcp: { current: McpInfo } = { current: NO_MCP };
  const selectedChat: { current: string | null } = { current: null };
  const character: { current: CharacterRuntime | null } = { current: null };
  const openTicket = { current: 0 };
  const redrawTicket = { current: 0 };
  const composing: { current: HTMLElement | null } = { current: null };
  const redrawDeferred = { current: false };

  const shell = createHudShell(deps.hudRoot, deps.clock);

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

  const send = async (mutation: StoreMutation): Promise<Result<StoreData, StoreFailure | IpcFailure>> => {
    const reply = await api.storeMutate(mutation);
    if (!reply.ok && reply.code === "store-io") announce(LABELS.storeFailed);
    return reply;
  };

  const createRequest = async (mutation: StoreMutation): Promise<void> => {
    const known = new Set(store.current.requests.map((request) => request.id));
    const reply = await send(mutation);
    if (!reply.ok) return;
    const created = reply.value.requests.find((request) => !known.has(request.id));
    if (created !== undefined) requestSpeech({ kind: "request-created", requestId: created.id });
  };

  const mutate = (mutation: StoreMutation): void => {
    void (mutation.op === "request.create" ? createRequest(mutation) : send(mutation));
  };

  const fetchSpeech = async (trigger: SpeechTrigger): Promise<SpeechPayload | null> => {
    try {
      const reply = await api.speechRequest(trigger);
      return reply.ok ? reply.value : null;
    } catch {
      return null;
    }
  };

  const loadWeather = async (): Promise<void> => {
    try {
      const reply = await api.weatherGet();
      weather.current = reply.ok ? reply.value : null;
    } catch {
      weather.current = null;
    }
  };

  const loadMcp = async (): Promise<void> => {
    try {
      mcp.current = await api.mcpInfo();
    } catch {
      mcp.current = NO_MCP;
    }
  };

  const refreshNews = async (): Promise<void> => {
    try {
      const feeds = await api.newsRaw();
      const items = feeds.ok ? feeds.value.flatMap((feed) => parseFeed(feed)) : [];
      if (items.length > 0) mutate({ op: "news.ingest-rss", items });
    } catch {
      return;
    }
  };

  const openOrca = async (): Promise<void> => {
    try {
      const reply = await api.orcaOpen();
      if (!reply.ok) announce(LABELS.orcaMissing);
    } catch {
      return;
    }
  };

  const prepare = (panel: PanelId): Promise<void> => {
    if (panel === "weather") return loadWeather();
    if (panel === "settings") return loadMcp();
    return Promise.resolve();
  };

  const panelFrame = (): HTMLElement | null =>
    deps.hudRoot.querySelector<HTMLElement>(`[${UI_ATTRIBUTE}="${UI_MARKS.panel}"]`);

  const localActions: LocalPanelActions = {
    mutate,
    requestSpeech,
    regenerateToken: async () => {
      const renewed = await api.mcpRegenerateToken();
      mcp.current = renewed;
      return renewed;
    },
    copyText: (text) => {
      void navigator.clipboard.writeText(text);
    },
  };

  const orcaActions: OrcaPanelActions = {
    mutate,
    openOrca: () => {
      void openOrca();
    },
    selectChat: (chatId) => {
      selectedChat.current = chatId;
      redrawOpenPanel(CHAT_BOUND_FIELDS);
    },
  };

  const contentOf = (panel: PanelId): readonly HTMLElement[] =>
    isOrcaPanel(panel)
      ? renderOrcaPanel(panel, { store: store.current, selectedChatId: selectedChat.current }, orcaActions)
      : renderLocalPanel(panel, { store: store.current, now: deps.clock(), weather: weather.current, mcp: mcp.current }, localActions);

  const isComposing = (): boolean => {
    const field = composing.current;
    return field !== null && field.isConnected && panelFrame()?.contains(field) === true;
  };

  const draw = (panel: PanelId, kept: PanelState | null): void => {
    redrawDeferred.current = false;
    shell.openPanel(panel, contentOf(panel));
    const frame = panelFrame();
    if (kept !== null && frame !== null) restorePanelState(frame, kept);
  };

  const redrawOpenPanel = (dropped: readonly string[]): void => {
    const panel = shell.openedPanel();
    if (panel === null) return;
    const frame = panelFrame();
    draw(panel, frame === null ? null : omitPanelFields(capturePanelState(frame), dropped));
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
    redrawOpenPanel([]);
  };

  const canOpen = (panel: PanelId): boolean => !isOrcaPanel(panel) || link.current === "connected";

  const openFromLauncher = async (panel: PanelId): Promise<void> => {
    if (!canOpen(panel)) return;
    openTicket.current += 1;
    const mine = openTicket.current;
    if (shell.openedPanel() === panel) {
      shell.closePanel();
      return;
    }
    await prepare(panel);
    if (mine !== openTicket.current || !canOpen(panel)) return;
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

  const launcher = createLauncher(deps.hudRoot, {
    onSelect: (panel) => {
      void openFromLauncher(panel);
    },
    onHide: () => {
      void api.windowHide();
    },
  });

  const itemStack = createItemStack(deps.hudRoot, {
    answer: (questionId, selected, freeText) => {
      mutate({ op: "question.answer", questionId, selected, freeText });
    },
    openOrca: orcaActions.openOrca,
  });

  const applyStore = (next: StoreData): void => {
    const previous = store.current;
    store.current = next;
    itemStack.render(next.orca, link.current);
    launcher.setBadge("notices", unreadNotices(next));
    void redrawForStore(mcpSettingsChanged(previous, next));
  };

  const applyLink = (state: OrcaLinkState): void => {
    link.current = state;
    launcher.setLink(state);
    itemStack.render(store.current.orca, state);
    const opened = shell.openedPanel();
    if (state === "disconnected" && opened !== null && isOrcaPanel(opened)) shell.closePanel();
  };

  const scene = await deps.bootScene().catch(() => SCENE_REJECTED);
  character.current = createCharacterRuntime(scene.ok ? scene.value : null, {
    canvas: deps.canvas,
    audio: deps.audio,
    rng: deps.rng,
    bubble: (text, speaking) => shell.setBubble(text, speaking),
    volume: () => store.current.settings.voice.volume,
    fetchSpeech,
  });
  if (!scene.ok) shell.setBubble(UI_MESSAGES.sceneFailed, false);

  api.onLinkChanged(applyLink);
  api.onPresenceChanged((notice) => character.current?.applyPresence(notice));
  api.onStoreChanged(applyStore);
  api.onSpeechPush((payload) => character.current?.pushSpeech(payload));

  applyStore(await api.storeSnapshot());
  const ready = await api.rendererReady();
  applyLink(ready.link);
  character.current?.applyPresence(ready.presence);
  character.current?.start();
};
