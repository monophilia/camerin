import { hc } from "hono/client";
import {
  EXPRESSIONS,
  FEED_FAILURES,
  MCP_SERVER_STATES,
  MODEL_SOURCES,
  MODEL_STATES,
  MODEL_VIOLATION_KINDS,
  ORCA_LINK_STATES,
  ORCA_SEND_FAILURES,
  POSTAL_FAILURES,
  RELAY,
  RELAY_CLIENT,
  RELAY_FAILURES,
  SPEECH_ORIGINS,
  STORE_FAILURES,
  TTS_INSTALL_FAILURES,
  TTS_INSTALL_PHASES,
  VISEMES,
  VOICE_STATUSES,
  WEATHER_ICONS,
} from "../../contract/types";
import type {
  AttentionNotice,
  McpInfo,
  ModelCatalog,
  ModelEntry,
  ModelRef,
  OrcaLinkState,
  PhonemeCue,
  PhonemeTimeline,
  PlaceCandidate,
  PlatformPort,
  PlatformSocket,
  PresenceMode,
  RawFeed,
  RelayClient,
  RelayClientEvent,
  RelayConnectionState,
  RelayEndpoint,
  RelayFailure,
  RelayServerEvent,
  Result,
  RoomApi,
  SpeechMeta,
  SpeechPayload,
  StoreData,
  TtsInstalledPaths,
  TtsInstallStatus,
  WeatherHour,
  WeatherView,
} from "../../contract/types";
import type { RelayApiApp } from "../../main/http/api-routes";
import { type Guard, isFiniteNumber, isText, listOf, literal, nullable, oneOf, shape } from "../../shared/guards/primitives";
import { isStoreData } from "../../shared/guards/store";

type RelayTimers = { set(cb: () => void, ms: number): number; clear(handle: number): void };

type Reply = { readonly status: number; text(): Promise<string> };

const UNREACHABLE = { ok: false, code: "relay-unreachable" } as const;
const UNAUTHORIZED = { ok: false, code: "relay-unauthorized" } as const;
const BAD_RESPONSE = { ok: false, code: "relay-bad-response" } as const;

const AUDIO_PATH_PREFIX = `${RELAY.apiPrefix}/speech/audio/`;

const isTrue: Guard<true> = (value): value is true => value === true;
const isFalse: Guard<false> = (value): value is false => value === false;
const isAudioPath: Guard<string> = (value): value is string => typeof value === "string" && value.startsWith(AUDIO_PATH_PREFIX);

const anyOf =
  <T>(guards: readonly Guard<T>[]): Guard<T> =>
  (value): value is T =>
    guards.some((guard) => guard(value));

const resultOf = <T, C extends string>(value: Guard<T>, code: Guard<C>): Guard<Result<T, C>> =>
  anyOf<Result<T, C>>([
    shape<{ readonly ok: true; readonly value: T }>({ ok: isTrue, value }),
    shape<{ readonly ok: false; readonly code: C }>({ ok: isFalse, code }),
  ]);

const relayOr = <const L extends readonly string[]>(codes: L) => oneOf([...RELAY_FAILURES, ...codes]);

const RELAY_ONLY = oneOf(RELAY_FAILURES);
const isLink = oneOf(ORCA_LINK_STATES);

const isTtsStatus = shape<TtsInstallStatus>({
  phase: oneOf(TTS_INSTALL_PHASES),
  receivedBytes: isFiniteNumber,
  totalBytes: isFiniteNumber,
  failure: nullable(oneOf(TTS_INSTALL_FAILURES)),
  installedPaths: nullable(shape<TtsInstalledPaths>({ executable: isText, modelPath: isText })),
});

const isTimeline = shape<PhonemeTimeline>({
  cues: listOf(shape<PhonemeCue>({ startSec: isFiniteNumber, endSec: isFiniteNumber, viseme: oneOf([...VISEMES, "rest"]) })),
});

const isSpeechMeta = shape<SpeechMeta>({
  utteranceId: isText,
  text: isText,
  expression: oneOf(EXPRESSIONS),
  origin: oneOf(SPEECH_ORIGINS),
  timeline: nullable(isTimeline),
  voiceStatus: oneOf(VOICE_STATUSES),
  audioPath: nullable(isAudioPath),
});

const isAttention = shape<AttentionNotice>({
  kind: oneOf(["needs-you", "error", "question"]),
  title: isText,
  body: nullable(isText),
});

const isWeatherView = shape<WeatherView>({
  city: isText,
  condition: isText,
  icon: oneOf(WEATHER_ICONS),
  tempC: isFiniteNumber,
  humidityPct: isFiniteNumber,
  hourly: listOf(
    shape<WeatherHour>({ hour: isFiniteNumber, condition: isText, icon: oneOf(WEATHER_ICONS), tempC: isFiniteNumber, precipPct: isFiniteNumber }),
  ),
  fetchedAt: isText,
});

const isMcpInfo = shape<McpInfo>({ state: oneOf(MCP_SERVER_STATES), url: isText, token: isText });

const isModelCatalog = shape<ModelCatalog>({
  entries: listOf(
    shape<ModelEntry>({
      ref: shape<ModelRef>({ source: oneOf(MODEL_SOURCES), id: isText }),
      displayName: isText,
      state: oneOf(MODEL_STATES),
      problem: nullable(oneOf(MODEL_VIOLATION_KINDS)),
      rootUrl: isText,
      backgroundUrl: isText,
    }),
  ),
  userDir: isText,
});

type Hello = Extract<RelayServerEvent, { type: "hello" }>;

const isServerEvent = anyOf<RelayServerEvent>([
  shape<Hello>({ type: literal("hello"), store: isStoreData, link: isLink, tts: isTtsStatus }),
  shape<Extract<RelayServerEvent, { type: "store-changed" }>>({ type: literal("store-changed"), store: isStoreData }),
  shape<Extract<RelayServerEvent, { type: "speech" }>>({ type: literal("speech"), speech: isSpeechMeta }),
  shape<Extract<RelayServerEvent, { type: "link-changed" }>>({ type: literal("link-changed"), link: isLink }),
  shape<Extract<RelayServerEvent, { type: "tts-install-changed" }>>({ type: literal("tts-install-changed"), tts: isTtsStatus }),
  shape<Extract<RelayServerEvent, { type: "attention" }>>({ type: literal("attention"), attention: isAttention }),
]);

const STORE_RESULT = resultOf(isStoreData, RELAY_ONLY);
const MUTATE_RESULT = resultOf(isStoreData, relayOr(STORE_FAILURES));
const SPEECH_RESULT = resultOf(isSpeechMeta, RELAY_ONLY);
const WEATHER_RESULT = resultOf(isWeatherView, relayOr(FEED_FAILURES));
const NEWS_RESULT = resultOf(listOf(shape<RawFeed>({ url: isText, xml: isText })), relayOr(FEED_FAILURES));
const MCP_RESULT = resultOf(isMcpInfo, RELAY_ONLY);
const READY_RESULT = resultOf(shape<{ readonly link: OrcaLinkState }>({ link: isLink }), RELAY_ONLY);
const ORCA_RESULT = resultOf(isTrue, relayOr([...ORCA_SEND_FAILURES, ...STORE_FAILURES]));
const DONE_RESULT = resultOf(isTrue, RELAY_ONLY);
const POSTAL_RESULT = resultOf(
  listOf(shape<PlaceCandidate>({ label: isText, prefecture: isText, latitude: isFiniteNumber, longitude: isFiniteNumber })),
  relayOr(POSTAL_FAILURES),
);
const TTS_STATUS_RESULT = resultOf(isTtsStatus, RELAY_ONLY);
const TTS_RESULT = resultOf(isTrue, relayOr(TTS_INSTALL_FAILURES));
const MODELS_RESULT = resultOf(isModelCatalog, RELAY_ONLY);

const parseAs = <T>(text: string, guard: Guard<T>): T | null => {
  try {
    const parsed = JSON.parse(text);
    return guard(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const requestUrl = (input: RequestInfo | URL): string => (input instanceof Request ? input.url : String(input));

const trimBase = (baseUrl: string): string => baseUrl.replace(/\/+$/, "");

const socketUrl = (baseUrl: string): string => `${trimBase(baseUrl).replace(/^http/, "ws")}${RELAY.eventsPath}`;

const presenceText = (mode: PresenceMode): string => JSON.stringify({ type: "presence", mode } satisfies RelayClientEvent);

const watchText = (chatId: string | null): string => JSON.stringify({ type: "watch", chatId } satisfies RelayClientEvent);

const emit = <T>(listeners: ReadonlySet<(value: T) => void>, value: T): void => {
  for (const listener of listeners) {
    listener(value);
  }
};

export const createRelayClient = async (deps: { platform: PlatformPort; timers: RelayTimers }): Promise<RelayClient> => {
  const { platform, timers } = deps;

  const connect = (endpoint: RelayEndpoint) => ({
    endpoint,
    rpc: hc<RelayApiApp>(endpoint.baseUrl, {
      fetch: (input: RequestInfo | URL, init?: RequestInit) => platform.fetch(requestUrl(input), init ?? {}),
      headers: { Authorization: `Bearer ${endpoint.token}` },
    }),
  });
  type Connection = ReturnType<typeof connect>;
  type Rpc = Connection["rpc"];

  const generationRef = { current: 0 };
  const connectionRef: { current: Connection | null } = { current: null };
  const socketRef: { current: PlatformSocket | null } = { current: null };
  const retryRef: { current: number | null } = { current: null };
  const delayRef: { current: number } = { current: RELAY_CLIENT.reconnectInitialMs };
  const stateRef: { current: RelayConnectionState } = { current: "connecting" };
  const presenceRef: { current: PresenceMode | null } = { current: null };
  const watchRef: { current: { readonly chatId: string | null } | null } = { current: null };
  const watchRequestRef: { current: Parameters<RoomApi["orcaWatchChat"]>[0] | null } = { current: null };
  const speechChain: { current: Promise<void> } = { current: Promise.resolve() };

  const connectionListeners = new Set<(state: RelayConnectionState) => void>();
  const ttsListeners = new Set<(status: TtsInstallStatus) => void>();
  const linkListeners = new Set<(state: OrcaLinkState) => void>();
  const storeListeners = new Set<(store: StoreData) => void>();
  const speechListeners = new Set<(payload: SpeechPayload) => void>();
  const attentionListeners = new Set<(notice: AttentionNotice) => void>();

  const isCurrent = (generation: number): boolean => generation === generationRef.current;

  const setState = (next: RelayConnectionState): void => {
    if (stateRef.current === next) return;
    stateRef.current = next;
    emit(connectionListeners, next);
  };

  const stopRetry = (): void => {
    const handle = retryRef.current;
    retryRef.current = null;
    return handle === null ? undefined : timers.clear(handle);
  };

  const markUnauthorized = (): void => {
    stopRetry();
    setState("unauthorized");
  };

  const unauthorizedAt = (generation: number): typeof UNAUTHORIZED => {
    void (isCurrent(generation) ? markUnauthorized() : undefined);
    return UNAUTHORIZED;
  };

  const call = async <T, C extends string>(
    send: (rpc: Rpc) => Promise<Reply>,
    guard: Guard<Result<T, C>>,
  ): Promise<Result<T, C | RelayFailure>> => {
    const generation = generationRef.current;
    const connection = connectionRef.current;
    if (connection === null) return UNREACHABLE;
    const reply = await Promise.resolve(connection.rpc)
      .then(send)
      .catch(() => null);
    if (reply === null) return UNREACHABLE;
    if (reply.status === 401) return unauthorizedAt(generation);
    const text = await reply.text().catch(() => null);
    if (text === null) return UNREACHABLE;
    return parseAs(text, guard) ?? BAD_RESPONSE;
  };

  const fetchBody = async <T>(path: string, read: (reply: Response) => Promise<T>): Promise<Result<T, RelayFailure>> => {
    const generation = generationRef.current;
    const connection = connectionRef.current;
    if (connection === null) return UNREACHABLE;
    const { baseUrl, token } = connection.endpoint;
    const reply = await Promise.resolve(`${trimBase(baseUrl)}${path}`)
      .then((url) => platform.fetch(url, { method: "GET", cache: "no-store", headers: { Authorization: `Bearer ${token}` } }))
      .catch(() => null);
    if (reply === null) return UNREACHABLE;
    if (reply.status === 401) return unauthorizedAt(generation);
    if (!reply.ok) return BAD_RESPONSE;
    return read(reply).then(
      (value): Result<T, RelayFailure> => ({ ok: true, value }),
      () => UNREACHABLE,
    );
  };

  const toPayload = async (meta: SpeechMeta): Promise<SpeechPayload> => {
    const { audioPath, ...speech } = meta;
    if (audioPath === null) return { ...speech, wav: null };
    const wav = await fetchBody(audioPath, async (reply) => new Uint8Array(await reply.arrayBuffer()));
    return wav.ok ? { ...speech, wav: wav.value } : { ...speech, wav: null, voiceStatus: "unavailable" };
  };

  const deliverSpeech = (generation: number, meta: SpeechMeta): void => {
    // 取れた順に渡さないのは、後のセリフの短い WAV が先のセリフを追い越すため
    const prepared = toPayload(meta);
    speechChain.current = speechChain.current
      .then(async () => {
        const payload = await prepared;
        return isCurrent(generation) ? emit(speechListeners, payload) : undefined;
      })
      .catch(() => undefined);
  };

  const watchChat = (request: Parameters<RoomApi["orcaWatchChat"]>[0]) =>
    call((rpc) => rpc.api.v1.orca["watch-chat"].$post({ json: request }), DONE_RESULT);

  const welcome = (hello: Hello): void => {
    emit(storeListeners, hello.store);
    emit(linkListeners, hello.link);
    emit(ttsListeners, hello.tts);
    delayRef.current = RELAY_CLIENT.reconnectInitialMs;
    setState("open");
    const presence = presenceRef.current;
    const watch = watchRef.current;
    const watchRequest = watchRequestRef.current;
    void (watchRequest === null ? undefined : watchChat(watchRequest));
    void (presence === null ? undefined : socketRef.current?.send(presenceText(presence)));
    return watch === null ? undefined : socketRef.current?.send(watchText(watch.chatId));
  };

  const receive = (generation: number, text: string): void => {
    const event = parseAs(text, isServerEvent);
    if (event === null) return;
    switch (event.type) {
      case "hello":
        return welcome(event);
      case "store-changed":
        return emit(storeListeners, event.store);
      case "speech":
        return deliverSpeech(generation, event.speech);
      case "link-changed":
        return emit(linkListeners, event.link);
      case "tts-install-changed":
        return emit(ttsListeners, event.tts);
      case "attention":
        return emit(attentionListeners, event.attention);
    }
  };

  const isUnauthorized = (): boolean => stateRef.current === "unauthorized";

  const recover = async (generation: number, endpoint: RelayEndpoint): Promise<void> => {
    if (isUnauthorized()) return;
    setState("reconnecting");
    await call((rpc) => rpc.api.v1.store.$get(), STORE_RESULT);
    if (!isCurrent(generation) || isUnauthorized()) return;
    const delay = delayRef.current;
    delayRef.current = Math.min(delay * RELAY_CLIENT.reconnectFactor, RELAY_CLIENT.reconnectMaxMs);
    retryRef.current = timers.set(() => {
      retryRef.current = null;
      void open(generation, endpoint);
    }, delay);
  };

  const open = async (generation: number, endpoint: RelayEndpoint): Promise<void> => {
    const ended = { current: false };
    const live = (): boolean => isCurrent(generation) && !ended.current;
    const end = (): void => {
      if (!live()) return;
      ended.current = true;
      socketRef.current = null;
      void recover(generation, endpoint);
    };
    const opened = await platform
      .openSocket(socketUrl(endpoint.baseUrl), [RELAY.wsProtocol, `${RELAY.wsTokenProtocolPrefix}${endpoint.token}`], {
        onOpen: () => undefined,
        onMessage: (text) => (live() ? receive(generation, text) : undefined),
        onClose: end,
      })
      .catch((): Result<PlatformSocket, RelayFailure> => UNREACHABLE);
    if (!opened.ok) return end();
    if (!live()) return opened.value.close();
    socketRef.current = opened.value;
  };

  const reconnect = async (): Promise<void> => {
    generationRef.current += 1;
    const generation = generationRef.current;
    const socket = socketRef.current;
    socketRef.current = null;
    connectionRef.current = null;
    socket?.close();
    stopRetry();
    delayRef.current = RELAY_CLIENT.reconnectInitialMs;
    setState("connecting");
    const read = await platform.relayEndpoint().catch(() => null);
    if (!isCurrent(generation)) return;
    const endpoint = read !== null && read.ok ? read.value : null;
    connectionRef.current = endpoint === null ? null : connect(endpoint);
    return endpoint === null ? setState("not-configured") : void open(generation, endpoint);
  };

  const api: RoomApi = {
    storeSnapshot: () => call((rpc) => rpc.api.v1.store.$get(), STORE_RESULT),
    storeMutate: (mutation) => call((rpc) => rpc.api.v1.store.mutate.$post({ json: mutation }), MUTATE_RESULT),
    speechRequest: async (trigger) => {
      const meta = await call((rpc) => rpc.api.v1.speech.request.$post({ json: trigger }), SPEECH_RESULT);
      return meta.ok ? { ok: true, value: await toPayload(meta.value) } : meta;
    },
    weatherGet: (refresh) =>
      call((rpc) => (refresh ? rpc.api.v1.weather.$get({ query: { refresh: "1" } }) : rpc.api.v1.weather.$get()), WEATHER_RESULT),
    newsRaw: () => call((rpc) => rpc.api.v1.news.raw.$get(), NEWS_RESULT),
    mcpInfo: () => call((rpc) => rpc.api.v1.mcp.info.$get(), MCP_RESULT),
    mcpRegenerateToken: () => call((rpc) => rpc.api.v1.mcp["regenerate-token"].$post(), MCP_RESULT),
    clientReady: () => call((rpc) => rpc.api.v1.client.ready.$post(), READY_RESULT),
    orcaSendChat: (request) => call((rpc) => rpc.api.v1.orca["send-chat"].$post({ json: request }), ORCA_RESULT),
    orcaAnswer: (request) => call((rpc) => rpc.api.v1.orca.answer.$post({ json: request }), ORCA_RESULT),
    orcaSendTodo: (request) => call((rpc) => rpc.api.v1.orca["send-todo"].$post({ json: request }), ORCA_RESULT),
    orcaWatchChat: (request) => {
      watchRequestRef.current = request;
      return watchChat(request);
    },
    placeLookupPostal: (request) =>
      call((rpc) => rpc.api.v1.place.postal.$get({ query: { postal: request.postal } }), POSTAL_RESULT),
    ttsInstallStatus: () => call((rpc) => rpc.api.v1.tts.install.$get(), TTS_STATUS_RESULT),
    ttsInstallStart: () => call((rpc) => rpc.api.v1.tts.install.start.$post(), TTS_RESULT),
    ttsInstallCancel: () => call((rpc) => rpc.api.v1.tts.install.cancel.$post(), DONE_RESULT),
    ttsInstallRemove: () => call((rpc) => rpc.api.v1.tts.install.remove.$post(), TTS_RESULT),
    modelList: () => call((rpc) => rpc.api.v1.models.$get(), MODELS_RESULT),
    fetchAsset: (path) => fetchBody(path, (reply) => reply.blob()),
    sendPresence: (mode) => {
      presenceRef.current = mode;
      return stateRef.current === "open" ? socketRef.current?.send(presenceText(mode)) : undefined;
    },
    sendWatch: (chatId) => {
      watchRef.current = { chatId };
      return stateRef.current === "open" ? socketRef.current?.send(watchText(chatId)) : undefined;
    },
    onConnectionChanged: (listener) => {
      connectionListeners.add(listener);
      listener(stateRef.current);
    },
    onTtsInstallChanged: (listener) => {
      ttsListeners.add(listener);
      return () => void ttsListeners.delete(listener);
    },
    onLinkChanged: (listener) => void linkListeners.add(listener),
    onStoreChanged: (listener) => void storeListeners.add(listener),
    onSpeechPush: (listener) => void speechListeners.add(listener),
    onAttention: (listener) => void attentionListeners.add(listener),
  };

  void reconnect();
  return { api, reconnect };
};
