import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { release } from "node:os";
import { join, resolve } from "node:path";
import { Menu, app, ipcMain, nativeImage, shell } from "electron";
import type { NativeImage } from "electron";
import {
  APP_PROTOCOL,
  DEV_ENV,
  IPC_EVENT,
  IRODORI,
  MCP,
  NEWS_FEED,
  ORCA_CLI,
  ORCA_LINK,
  PRESENCE_TIMING,
  TTS,
  WEATHER,
} from "../../contract/types";
import type {
  AppStatus,
  Clock,
  FeedProvider,
  McpInfo,
  McpServerState,
  NoticeKind,
  OrcaLinkState,
  PresenceEffect,
  PresenceEvent,
  PresenceNotice,
  PresenceState,
  RawFeed,
  RendererBoot,
  Scheduler,
  Settings,
  StoreData,
} from "../../contract/types";
import { APP_DISPLAY_NAME } from "../../shared/app-identity";
import { shouldSystemNotify, trayTitleFor } from "../../shared/attention";
import { isStoreData } from "../../shared/guards/store";
import { classifyIdleSample, reducePresence } from "../../shared/presence";
import { createAivisEngine } from "../adapters/aivis-engine";
import { spawnEngine } from "../adapters/engine-process";
import { createFileStore } from "../adapters/file-store";
import { createGuardedDownload } from "../adapters/guarded-download";
import { createPostalLookup } from "../adapters/heartrails";
import { createIrodoriWorker } from "../adapters/irodori-worker";
import { createLogger } from "../adapters/logger";
import { createMcpHttpServer } from "../adapters/mcp-server";
import { loadOrCreateToken, regenerateToken } from "../adapters/mcp-token";
import { createOpenMeteoProvider } from "../adapters/open-meteo";
import { openOrcaApp } from "../adapters/orca-app";
import { createOrcaCli } from "../adapters/orca-cli";
import { createPowerSource } from "../adapters/power";
import { createRssFetcher } from "../adapters/rss-fetch";
import { showSystemNotification } from "../adapters/system-notification";
import { createTray } from "../adapters/tray";
import { createTtsInstallFiles } from "../adapters/tts-install-files";
import { createVoiceFiles } from "../adapters/voice-files";
import { registerIpc } from "../ipc/register";
import { createEngineLifecycle } from "../services/engine-lifecycle";
import { cachedFeed } from "../services/feed-cache";
import { createSynthesis, parseWorkerLine, synthesizeLine, workerArgs } from "../services/irodori-protocol";
import { createMcpToolHandlers } from "../services/mcp-tools";
import { createOrcaCliSync } from "../services/orca-cli-sync";
import { createLinkTracker } from "../services/orca-link";
import { createOrcaSend } from "../services/orca-send";
import { pullOutbox } from "../services/outbox";
import { createSpeechService } from "../services/speech";
import { countOpenSchedule, resolveLine } from "../services/speech-lines";
import { createStoreService } from "../services/store-service";
import { createTtsInstall, startAndSelectIrodori } from "../services/tts-install";
import { createVoiceService } from "../services/voice";
import { createWeatherService } from "../services/weather";
import { appMenuTemplate } from "./app-menu";
import { applyDevDockIcon } from "./dock-icon";
import { createModelWiring, modelRoots } from "./model-wiring";
import { registerAppProtocol } from "./protocol";
import { createQuitControl } from "./quit";
import { createRoomWindow } from "./window";

type Ref<T> = { current: T };

type McpHttpServer = ReturnType<typeof createMcpHttpServer>;

type McpRuntime = { readonly state: McpServerState; readonly port: number | null };

type McpControl = {
  reconcile(settings: Settings["mcp"]): void;
  info(): Promise<McpInfo>;
  regenerateToken(): Promise<McpInfo>;
  shutdown(): Promise<void>;
};

type McpControlDeps = {
  readonly server: McpHttpServer;
  readonly tokenRef: Ref<string>;
  readonly userDataDir: string;
  settings(): Settings["mcp"];
  setListening(on: boolean): void;
  onFailure(): void;
};

type FeedHolder<T> = { readonly feed: FeedProvider<T>; sync(settings: Settings): void };

type Environment = {
  readonly userData: string;
  readonly assetRoot: string;
  readonly rendererRoot: string;
  readonly preloadPath: string;
};

const LOG_DIR = "logs";
const LOG_MAX_BYTES = 1048576;
const VOICE_CACHE_DIR = "voice-cache";
const DEV_DOCK_ICON = join("icon", "dock-dev.png");

const refOf = <T>(value: T): Ref<T> => ({ current: value });

const clock: Clock = { now: () => Date.now() };

const scheduler: Scheduler = {
  after: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

const devOverride = (name: string): string | null => {
  const value = app.isPackaged ? undefined : process.env[name];
  return value === undefined || value === "" ? null : resolve(value);
};

const resolveEnvironment = (): Environment => {
  const buildDir = resolve(import.meta.dirname, "..");
  return {
    userData: devOverride(DEV_ENV.userData) ?? app.getPath("userData"),
    assetRoot: devOverride(DEV_ENV.assetRoot) ?? join(buildDir, "..", "assets"),
    rendererRoot: join(buildDir, "renderer"),
    preloadPath: join(buildDir, "preload", "index.cjs"),
  };
};

const newsKey = (settings: Settings): string => JSON.stringify(settings.news.feedUrls);

const differs = <T>(before: T, after: T): boolean => JSON.stringify(before) !== JSON.stringify(after);

const createFeedHolder = <T>(keyOf: (settings: Settings) => string, build: () => FeedProvider<T>, initial: Settings): FeedHolder<T> => {
  const currentRef = refOf({ key: keyOf(initial), provider: build() });
  return {
    feed: { fetch: () => currentRef.current.provider.fetch() },
    sync: (settings) => {
      const key = keyOf(settings);
      if (key === currentRef.current.key) return;
      currentRef.current = { key, provider: build() };
    },
  };
};

const pendingOutboxOf = (store: StoreData): number => pullOutbox(store, Number.POSITIVE_INFINITY).entries.length;

const openQuestionsOf = (store: StoreData): number => store.orca.questions.filter((question) => !question.answered).length;

const createMcpControl = (deps: McpControlDeps): McpControl => {
  const { server, tokenRef } = deps;
  const queueRef = refOf<Promise<void>>(Promise.resolve());
  const runtimeRef = refOf<McpRuntime>({ state: "disabled", port: null });
  const closedRef = refOf(false);

  const stop = async (): Promise<void> => {
    await server.stop();
    runtimeRef.current = { state: "disabled", port: null };
    deps.setListening(false);
  };

  const start = async (port: number): Promise<void> => {
    const started = await server.start(port);
    runtimeRef.current = { state: started.ok ? "listening" : "port-in-use", port };
    deps.setListening(started.ok);
  };

  const apply = async (settings: Settings["mcp"]): Promise<void> => {
    const desired = settings.enabled ? settings.port : null;
    if (desired === runtimeRef.current.port) return;
    if (runtimeRef.current.port !== null) await stop();
    if (desired !== null) await start(desired);
  };

  const info = async (): Promise<McpInfo> => {
    await queueRef.current;
    return {
      state: runtimeRef.current.state,
      url: `http://${MCP.host}:${deps.settings().port}${MCP.path}`,
      token: tokenRef.current,
    };
  };

  return {
    reconcile: (settings) => {
      if (closedRef.current) return;
      queueRef.current = queueRef.current.then(() => apply(settings)).catch(() => deps.onFailure());
    },
    info,
    regenerateToken: async () => {
      tokenRef.current = await regenerateToken(deps.userDataDir, MCP.tokenFile);
      return info();
    },
    shutdown: async () => {
      closedRef.current = true;
      await Promise.all([server.stop(), queueRef.current.then(() => server.stop())]);
    },
  };
};

export const bootstrap = async (): Promise<void> => {
  const environment = resolveEnvironment();
  app.setPath("userData", environment.userData);
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }
  const modelRootDirs = modelRoots(environment.assetRoot, environment.userData);
  registerAppProtocol({
    renderer: environment.rendererRoot,
    assets: environment.assetRoot,
    builtinModels: modelRootDirs.builtin,
    userModels: modelRootDirs.user,
  });
  await app.whenReady();
  applyDevDockIcon<NativeImage>(
    { isPackaged: app.isPackaged, platform: process.platform, dock: app.dock, load: (path) => nativeImage.createFromPath(path) },
    join(environment.assetRoot, DEV_DOCK_ICON),
  );
  await mkdir(environment.userData, { recursive: true });

  const logger = createLogger(join(environment.userData, LOG_DIR), LOG_MAX_BYTES);
  const power = createPowerSource();
  const link = createLinkTracker(() => clock.now());
  const window = createRoomWindow(environment.preloadPath);
  const presenceRef = refOf<PresenceState>({ mode: "hidden", intent: "autonomous" });
  const batteryRef = refOf(power.onBattery());
  const sentLinkRef = refOf<OrcaLinkState>(link.state());
  const tokenRef = refOf(await loadOrCreateToken(environment.userData, MCP.tokenFile));

  const sendToRenderer = <T>(channel: string, payload: T): void => {
    if (window.isDestroyed() || window.webContents.isDestroyed()) return;
    window.webContents.send(channel, payload);
  };
  const presenceNotice = (): PresenceNotice => ({ ...presenceRef.current, onBattery: batteryRef.current });

  const fileStore = createFileStore(environment.userData);
  const store = createStoreService({
    read: fileStore.read,
    write: fileStore.write,
    validate: isStoreData,
    clock,
    newId: randomUUID,
  });
  await store.load();

  const aivis = createAivisEngine(TTS.aivisBaseUrl, TTS.requestTimeoutMs);
  const aivisLifecycle = createEngineLifecycle({
    health: () => aivis.health(),
    failed: () => false,
    spawn: (path) => spawnEngine(path, TTS.engineArgs),
    startTimeoutMs: TTS.engineStartTimeoutMs,
    clock,
    scheduler,
  });
  const irodoriWorker = createIrodoriWorker({
    launch: () => ttsInstall.launch(store.snapshot().settings),
    env: process.env,
    scheduler,
    protocol: { parseWorkerLine, workerArgs, synthesizeLine, createSynthesis },
  });
  const irodoriLifecycle = createEngineLifecycle({
    health: () => irodoriWorker.health(),
    failed: () => irodoriWorker.failed(),
    spawn: () => irodoriWorker.spawn(),
    startTimeoutMs: IRODORI.readyTimeoutMs,
    clock,
    scheduler,
  });
  const ttsRootDir = join(environment.userData, IRODORI.rootDir);
  const ttsInstall = createTtsInstall({
    platform: { platform: process.platform, arch: process.arch, release: release() },
    paths: { rootDir: ttsRootDir },
    download: createGuardedDownload(),
    files: createTtsInstallFiles(ttsRootDir),
    engine: irodoriLifecycle,
    notify: (installStatus) => sendToRenderer(IPC_EVENT.ttsInstallChanged, installStatus),
    clock,
  });
  const voice = createVoiceService({
    engines: {
      aivis: { engine: aivis, lifecycle: aivisLifecycle },
      irodori: { engine: irodoriWorker, lifecycle: irodoriLifecycle },
    },
    files: createVoiceFiles(environment.assetRoot, join(environment.userData, VOICE_CACHE_DIR)),
    sha256,
  });
  const speech = createSpeechService({
    resolveLine,
    store: () => store.snapshot(),
    voice,
    settings: () => store.snapshot().settings,
    push: (payload) => sendToRenderer(IPC_EVENT.speechPush, payload),
    mode: () => presenceRef.current.mode,
    link: () => link.state(),
    clock,
    newId: randomUUID,
  });

  const weather = createWeatherService(
    {
      fetch: (place) =>
        createOpenMeteoProvider({
          settings: () => place,
          fetch,
          timeoutMs: WEATHER.timeoutMs,
          maxBytes: WEATHER.maxBytes,
        }).fetch(),
      now: () => clock.now(),
      onSpeechWeather: (view) => speech.setWeather(view),
    },
    store.snapshot().settings.weather,
  );
  const buildNews = (): FeedProvider<readonly RawFeed[]> =>
    cachedFeed(createRssFetcher({ settings: () => store.snapshot().settings.news, fetch }), NEWS_FEED.cacheMs, () => clock.now());
  const news = createFeedHolder(newsKey, buildNews, store.snapshot().settings);

  const tray = createTray({
    open: () => dispatch("open-manual"),
    hide: () => dispatch("close"),
    quit: () => void quit.requestQuit(),
  });
  const refreshTray = (): void => tray.setTitle(trayTitleFor(store.snapshot(), link.state()));

  const syncLink = (): void => {
    const next = link.state();
    if (next === sentLinkRef.current) return;
    sentLinkRef.current = next;
    sendToRenderer(IPC_EVENT.linkChanged, next);
    refreshTray();
    if (next === "connected") speech.flush();
  };

  const noticeRef = refOf(presenceNotice());
  const publishPresence = (): void => {
    const next = presenceNotice();
    const sent = noticeRef.current;
    if (next.mode === sent.mode && next.intent === sent.intent && next.onBattery === sent.onBattery) return;
    noticeRef.current = next;
    sendToRenderer(IPC_EVENT.presenceChanged, next);
  };

  const effects: Readonly<Record<PresenceEffect, () => void>> = {
    none: () => undefined,
    "show-inactive": () => window.showInactive(),
    "show-focus": () => {
      app.focus({ steal: true });
      window.show();
      window.focus();
    },
    hide: () => window.hide(),
  };

  const dispatch = (event: PresenceEvent): void => {
    if (window.isDestroyed()) return;
    const before = presenceRef.current;
    const { state, effect } = reducePresence(before, event);
    presenceRef.current = state;
    effects[effect]();
    publishPresence();
    if (state.mode === "manual" && before.mode !== "manual") speech.flush();
    if (state.mode !== before.mode) sync.presenceChanged();
  };

  Menu.setApplicationMenu(Menu.buildFromTemplate(appMenuTemplate({ close: () => dispatch("close") })));

  const status = (): AppStatus => {
    const snapshot = store.snapshot();
    return {
      mode: presenceRef.current.mode,
      link: link.state(),
      openSchedule: countOpenSchedule(snapshot),
      pendingOutbox: pendingOutboxOf(snapshot),
      openQuestions: openQuestionsOf(snapshot),
      queuedLines: speech.queued(),
    };
  };

  const onAttention = (kind: NoticeKind, title: string): void => {
    if (!shouldSystemNotify(kind, presenceRef.current.mode)) return;
    showSystemNotification(APP_DISPLAY_NAME, title, () => dispatch("open-manual"));
  };

  const orcaCliOverride = devOverride(DEV_ENV.orcaCli);
  const orcaCli = createOrcaCli({
    binPath: () => orcaCliOverride ?? join(store.snapshot().settings.orca.appPath, ORCA_CLI.binRelativePath),
    env: process.env,
  });
  const sync = createOrcaCliSync({
    cli: orcaCli,
    store,
    link,
    announce: {
      questionAsked: (questionId) => speech.announce({ kind: "question-asked", questionId }),
      needsYou: (question) => onAttention("needs-you", question.text),
      chatReplied: (chatId) => speech.announce({ kind: "chat-replied", chatId }),
    },
    clock,
    scheduler,
    linkChanged: syncLink,
    mode: () => presenceRef.current.mode,
    settings: () => store.snapshot().settings.orca,
  });
  const orcaSend = createOrcaSend({ cli: orcaCli, store, link, sync });

  const mcpServer = createMcpHttpServer({
    token: () => tokenRef.current,
    handlers: createMcpToolHandlers({ store, speech, status, onAttention }),
    onAuthorized: () => {
      link.touch();
      syncLink();
    },
    clock,
    logger,
    limits: { maxCallsPerMinute: MCP.maxCallsPerMinute, maxBodyBytes: MCP.maxBodyBytes },
  });
  const mcp = createMcpControl({
    server: mcpServer,
    tokenRef,
    userDataDir: environment.userData,
    settings: () => store.snapshot().settings.mcp,
    setListening: (on) => {
      link.setListening(on);
      syncLink();
    },
    onFailure: () => logger.error("mcp-control-failed", {}),
  });

  registerIpc(ipcMain, {
    store,
    speech,
    weather,
    news: news.feed,
    orcaSend,
    postalLookup: createPostalLookup({ fetch }),
    ttsInstall: {
      status: ttsInstall.status,
      start: () => startAndSelectIrodori(ttsInstall, store),
      cancel: ttsInstall.cancel,
      remove: ttsInstall.remove,
    },
    models: createModelWiring({
      assetRoot: environment.assetRoot,
      userData: environment.userData,
      logger,
      open: (path) => shell.openPath(path),
    }),
    mcpInfo: mcp.info,
    mcpRegenerateToken: mcp.regenerateToken,
    windowHide: () => dispatch("close"),
    rendererReady: (): RendererBoot => {
      speech.flush();
      return { presence: presenceNotice(), link: link.state() };
    },
    orcaOpen: () =>
      openOrcaApp(store.snapshot().settings.orca.appPath, { exists: existsSync, open: (path) => shell.openPath(path) }),
    orcaWatchChat: (chatId) => sync.watchChat(chatId),
  });

  const settingsRef = refOf(store.snapshot().settings);
  store.onChange((snapshot) => {
    const previous = settingsRef.current;
    settingsRef.current = snapshot.settings;
    weather.setPlace(snapshot.settings.weather);
    refreshTray();
    sendToRenderer(IPC_EVENT.storeChanged, snapshot);
    news.sync(snapshot.settings);
    mcp.reconcile(snapshot.settings.mcp);
    if (differs(previous.orca, snapshot.settings.orca)) sync.settingsChanged();
    if (differs(previous.voice, snapshot.settings.voice)) {
      voice.settingsChanged(previous, snapshot.settings).catch(() => logger.error("voice-settings-apply-failed", {}));
    }
  });

  power.onSuspend(() => dispatch("suspend"));
  power.onLock(() => dispatch("locked"));
  power.onPowerSourceChanged((onBattery) => {
    batteryRef.current = onBattery;
    publishPresence();
  });

  const timers = [
    setInterval(() => dispatch(classifyIdleSample(power.idleSeconds(), power.locked())), PRESENCE_TIMING.pollIntervalMs),
    setInterval(syncLink, ORCA_LINK.checkIntervalMs),
  ];
  const quit = createQuitControl({
    app,
    stopTimers: () => {
      for (const timer of timers) clearInterval(timer);
      sync.stop();
    },
    closeMcp: () => mcp.shutdown(),
    closeEngine: async () => {
      await Promise.all([aivisLifecycle.shutdown(), irodoriLifecycle.shutdown()]);
    },
  });

  window.on("close", (event) => {
    if (quit.allowsWindowClose()) return;
    event.preventDefault();
    dispatch("close");
  });
  app.on("window-all-closed", () => undefined);
  app.on("activate", () => dispatch("open-manual"));
  app.on("second-instance", () => dispatch("open-manual"));

  mcp.reconcile(store.snapshot().settings.mcp);
  refreshTray();
  window.loadURL(APP_PROTOCOL.entry).catch(() => logger.error("window-load-failed", {}));
  sync.start();
};

bootstrap().catch((error: Error) => {
  console.error(error);
  app.exit(1);
});
