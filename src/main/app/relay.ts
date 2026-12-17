import { createHash, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { release } from "node:os";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import type { ServerType } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import { IRODORI, MCP, MODEL_CATALOG, NEWS_FEED, ORCA_CLI, ORCA_LINK, RELAY, TTS, WEATHER } from "../../contract/types";
import type {
  AppStatus,
  AttentionNotice,
  Clock,
  FeedProvider,
  McpInfo,
  ModelSource,
  NoticeKind,
  OrcaLinkState,
  RawFeed,
  RelayConfig,
  RelayServerEvent,
  Scheduler,
  Settings,
  StoreData,
} from "../../contract/types";
import { shouldSystemNotify } from "../../shared/attention";
import { isStoreData } from "../../shared/guards/store";
import { createAivisEngine } from "../adapters/aivis-engine";
import { createAssetFiles } from "../adapters/asset-files";
import { spawnEngine } from "../adapters/engine-process";
import { createFileStore } from "../adapters/file-store";
import { createGuardedDownload } from "../adapters/guarded-download";
import { createPostalLookup } from "../adapters/heartrails";
import { createIrodoriWorker } from "../adapters/irodori-worker";
import { createLogger } from "../adapters/logger";
import { createMcpHandler } from "../adapters/mcp-server";
import { loadOrCreateToken, regenerateToken, secretEquals, tokenMatches } from "../adapters/mcp-token";
import { createModelFolderPort, listModelDirs } from "../adapters/model-files";
import { createOpenMeteoProvider } from "../adapters/open-meteo";
import { createOrcaCli } from "../adapters/orca-cli";
import { createRssFetcher } from "../adapters/rss-fetch";
import { createTtsInstallFiles } from "../adapters/tts-install-files";
import { createVoiceFiles } from "../adapters/voice-files";
import { createRelayApp } from "../http/relay-app";
import { createAudioCache } from "../services/audio-cache";
import { createClientHub } from "../services/client-hub";
import { createEngineLifecycle } from "../services/engine-lifecycle";
import { cachedFeed } from "../services/feed-cache";
import { createSynthesis, parseWorkerLine, synthesizeLine, workerArgs } from "../services/irodori-protocol";
import { createMcpToolHandlers } from "../services/mcp-tools";
import { createModelCatalog } from "../services/model-catalog";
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

type Ref<T> = { current: T };

type FeedHolder<T> = { readonly feed: FeedProvider<T>; sync(settings: Settings): void };

const LOG_DIR = "logs";
const LOG_MAX_BYTES = 1048576;
const VOICE_CACHE_DIR = "voice-cache";
const CLOSE_GOING_AWAY = 1001;
const SIDECAR_NONCE_HEADER = "x-camerin-sidecar-nonce";

const refOf = <T>(value: T): Ref<T> => ({ current: value });

const clock: Clock = { now: () => Date.now() };

const scheduler: Scheduler = {
  after: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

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

const attentionKindOf = (kind: NoticeKind): AttentionNotice["kind"] | null => (kind === "needs-you" || kind === "error" ? kind : null);

const listening = (server: ServerType): Promise<void> =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.once("listening", () => {
      server.off("error", reject);
      resolve();
    });
  });

const closeServer = (server: ServerType): Promise<void> =>
  new Promise((resolve) => {
    server.close(() => resolve());
    if ("closeIdleConnections" in server) server.closeIdleConnections();
  });

const stampSidecarNonce =
  (nonce: string): MiddlewareHandler =>
  async (c, next) => {
    await next();
    if (c.res.ok) c.header(SIDECAR_NONCE_HEADER, nonce);
  };

export const startRelay = async (config: RelayConfig, sidecarNonce: string | null): Promise<{ stop(): Promise<void> }> => {
  await mkdir(config.dataDir, { recursive: true });
  const logger = createLogger(join(config.dataDir, LOG_DIR), LOG_MAX_BYTES);
  const hub = createClientHub();
  const link = createLinkTracker(() => clock.now());
  const audio = createAudioCache({ max: RELAY.audioCacheMax, ttlMs: RELAY.audioTtlMs, now: () => clock.now() });
  const closedRef = refOf(false);
  const mcpTokenRef = refOf(await loadOrCreateToken(config.dataDir, MCP.tokenFile));
  const clientToken = await loadOrCreateToken(config.dataDir, RELAY.clientTokenFile);

  const fileStore = createFileStore(config.dataDir);
  const store = createStoreService({
    read: fileStore.read,
    write: fileStore.write,
    validate: isStoreData,
    clock,
    newId: randomUUID,
  });
  await store.load();
  link.setListening(store.snapshot().settings.mcp.enabled);
  const sentLinkRef = refOf<OrcaLinkState>(link.state());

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
  const ttsRootDir = join(config.dataDir, IRODORI.rootDir);
  const ttsInstall = createTtsInstall({
    platform: { platform: process.platform, arch: process.arch, release: release() },
    paths: { rootDir: ttsRootDir },
    download: createGuardedDownload(),
    files: createTtsInstallFiles(ttsRootDir),
    engine: irodoriLifecycle,
    notify: (installStatus) => {
      ttsStatusRef.current = installStatus;
      hub.broadcast({ type: "tts-install-changed", tts: installStatus });
    },
    clock,
  });
  const ttsStatusRef = refOf(await ttsInstall.status());
  const voice = createVoiceService({
    engines: {
      aivis: { engine: aivis, lifecycle: aivisLifecycle },
      irodori: { engine: irodoriWorker, lifecycle: irodoriLifecycle },
    },
    files: createVoiceFiles(config.assetRoot, join(config.dataDir, VOICE_CACHE_DIR)),
    sha256,
  });
  const speech = createSpeechService({
    resolveLine,
    store: () => store.snapshot(),
    voice,
    settings: () => store.snapshot().settings,
    push: (payload) => hub.broadcast({ type: "speech", speech: audio.toMeta(payload) }),
    mode: () => hub.presenceMode(),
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

  const syncLink = (): void => {
    const next = link.state();
    if (next === sentLinkRef.current) return;
    sentLinkRef.current = next;
    hub.broadcast({ type: "link-changed", link: next });
    if (next === "connected") speech.flush();
  };

  const status = (): AppStatus => {
    const snapshot = store.snapshot();
    return {
      mode: hub.presenceMode(),
      link: link.state(),
      openSchedule: countOpenSchedule(snapshot),
      pendingOutbox: pendingOutboxOf(snapshot),
      openQuestions: openQuestionsOf(snapshot),
      queuedLines: speech.queued(),
    };
  };

  const onAttention = (kind: NoticeKind, title: string): void => {
    const attentionKind = attentionKindOf(kind);
    if (attentionKind === null || !shouldSystemNotify(kind, hub.presenceMode())) return;
    hub.broadcast({ type: "attention", attention: { kind: attentionKind, title, body: null } });
  };

  const orcaCli = createOrcaCli({
    binPath: () => config.orcaCliPath ?? join(store.snapshot().settings.orca.appPath, ORCA_CLI.binRelativePath),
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
    mode: () => hub.presenceMode(),
    watchedChats: () => hub.watchedChats(),
    settings: () => store.snapshot().settings.orca,
  });
  const orcaSend = createOrcaSend({ cli: orcaCli, store, link, sync });

  const mcpInfo = async (): Promise<McpInfo> => ({
    state: store.snapshot().settings.mcp.enabled ? "listening" : "disabled",
    url: `${config.publicUrl}${RELAY.mcpPath}`,
    token: mcpTokenRef.current,
  });

  const modelRoots: Readonly<Record<ModelSource, string>> = {
    builtin: join(config.assetRoot, MODEL_CATALOG.builtinDir),
    user: join(config.dataDir, MODEL_CATALOG.userDir),
  };
  const catalog = createModelCatalog({
    listDirs: (source) => listModelDirs(modelRoots[source]),
    folder: (source, name) => createModelFolderPort(modelRoots[source], name),
    userDir: modelRoots.user,
    logger,
  });

  const files = createAssetFiles({ assetRoot: config.assetRoot, dataDir: config.dataDir, webRoot: config.webRoot }, RELAY.maxAssetBytes);

  const root = new Hono();
  root.onError((_error, c) => {
    logger.error("relay-server-error", {});
    return c.body(null, 500);
  });
  const { injectWebSocket, upgradeWebSocket, wss } = createNodeWebSocket({ app: root });
  if (sidecarNonce !== null) root.use(RELAY.healthPath, stampSidecarNonce(sidecarNonce));
  root.route(
    "/",
    createRelayApp({
      auth: {
        allowedHosts: config.allowedHosts,
        clientToken: () => clientToken,
        mcpToken: () => mcpTokenRef.current,
        tokenMatches,
        secretEquals,
        logger,
      },
      api: {
        store,
        speech,
        weather,
        news: news.feed,
        mcpInfo,
        mcpRegenerate: async () => {
          mcpTokenRef.current = await regenerateToken(config.dataDir, MCP.tokenFile);
          return mcpInfo();
        },
        orcaSend,
        orcaWatch: (chatId) => sync.watchChat(chatId),
        postal: createPostalLookup({ fetch }),
        ttsInstall: {
          status: ttsInstall.status,
          start: () => startAndSelectIrodori(ttsInstall, store),
          cancel: ttsInstall.cancel,
          remove: ttsInstall.remove,
        },
        models: catalog,
        clientReady: () => {
          speech.flush();
          return { link: link.state() };
        },
        audio,
        logger,
      },
      events: {
        upgradeWebSocket,
        hub,
        hello: (): RelayServerEvent => ({ type: "hello", store: store.snapshot(), link: link.state(), tts: ttsStatusRef.current }),
        newId: randomUUID,
      },
      assets: { model: files.model, background: files.background },
      mcp: {
        enabled: () => !closedRef.current && store.snapshot().settings.mcp.enabled,
        handler: createMcpHandler({
          handlers: createMcpToolHandlers({ store, speech, status, onAttention }),
          onAuthorized: () => {
            link.touch();
            syncLink();
          },
          clock,
          logger,
          limits: { maxCallsPerMinute: MCP.maxCallsPerMinute, maxBodyBytes: MCP.maxBodyBytes },
        }),
      },
      web: config.webRoot === null ? null : files.web,
    }),
  );

  const settingsRef = refOf(store.snapshot().settings);
  store.onChange((snapshot) => {
    const previous = settingsRef.current;
    settingsRef.current = snapshot.settings;
    weather.setPlace(snapshot.settings.weather);
    hub.broadcast({ type: "store-changed", store: snapshot });
    news.sync(snapshot.settings);
    link.setListening(snapshot.settings.mcp.enabled);
    syncLink();
    if (differs(previous.orca, snapshot.settings.orca)) sync.settingsChanged();
    if (differs(previous.voice, snapshot.settings.voice)) {
      voice.settingsChanged(previous, snapshot.settings).catch(() => logger.error("voice-settings-apply-failed", {}));
    }
  });

  hub.onPresenceChange((mode) => {
    if (mode === "manual") speech.flush();
    sync.presenceChanged();
  });

  const server = serve({ fetch: root.fetch, hostname: config.host, port: config.port });
  injectWebSocket(server);
  await listening(server);
  server.on("error", () => logger.error("relay-server-error", {}));
  process.on("uncaughtException", () => logger.error("relay-server-error", {}));
  process.on("unhandledRejection", () => logger.error("relay-server-error", {}));

  const timers = [setInterval(syncLink, ORCA_LINK.checkIntervalMs)];
  sync.start();

  const stop = async (): Promise<void> => {
    if (closedRef.current) return;
    closedRef.current = true;
    for (const timer of timers) clearInterval(timer);
    sync.stop();
    for (const socket of wss.clients) socket.close(CLOSE_GOING_AWAY);
    await Promise.all([aivisLifecycle.shutdown(), irodoriLifecycle.shutdown(), closeServer(server)]);
  };

  const shutdown = (): void => {
    setTimeout(() => process.exit(0), RELAY.shutdownGraceMs).unref();
    void stop()
      .catch(() => logger.error("relay-server-error", {}))
      .then(() => process.exit(0));
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  if (sidecarNonce !== null) process.stdin.once("end", shutdown).resume();

  logger.info("relay-listening", { host: config.host, port: config.port });
  return { stop };
};
