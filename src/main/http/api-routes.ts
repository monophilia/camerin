import { Hono } from "hono";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { routePath } from "hono/route";
import { RELAY, RELAY_ROUTES } from "../../contract/types";
import type {
  FeedFailure,
  FeedProvider,
  Logger,
  McpInfo,
  ModelCatalog,
  OrcaLinkState,
  PostalLookupPort,
  RawFeed,
  Result,
  SpeechMeta,
  SpeechPayload,
  SpeechTrigger,
  WeatherView,
} from "../../contract/types";
import {
  isOrcaAnswerRequest,
  isOrcaSendChatRequest,
  isOrcaSendTodoRequest,
  isOrcaWatchChatRequest,
  isPostalLookupRequest,
  isSpeechTrigger,
  isStoreMutation,
} from "../../shared/guards/ipc";
import type { OrcaSend } from "../services/orca-send";
import type { StoreService } from "../services/store-service";
import type { TtsInstall } from "../services/tts-install";

export type RelayApiDeps = {
  readonly store: Pick<StoreService, "snapshot" | "mutate">;
  readonly speech: { request(trigger: SpeechTrigger): Promise<SpeechPayload> };
  readonly weather: { get(refresh: boolean): Promise<Result<WeatherView, FeedFailure>> };
  readonly news: FeedProvider<readonly RawFeed[]>;
  readonly mcpInfo: () => Promise<McpInfo>;
  readonly mcpRegenerate: () => Promise<McpInfo>;
  readonly orcaSend: OrcaSend;
  readonly orcaWatch: (chatId: string | null) => void;
  readonly postal: PostalLookupPort;
  readonly ttsInstall: Pick<TtsInstall, "status" | "start" | "cancel" | "remove">;
  readonly models: { list(): Promise<ModelCatalog> };
  readonly clientReady: () => { readonly link: OrcaLinkState };
  readonly audio: { toMeta(payload: SpeechPayload): SpeechMeta; get(id: string): Uint8Array | null };
  readonly logger: Logger;
};

const INVALID = { ok: false, code: "relay-invalid-payload" } as const;
const INTERNAL = { ok: false, code: "relay-internal" } as const;
const TRUE_RESULT = { ok: true, value: true } as const;

const readJson = (c: Context) => c.req.json().catch(() => null);

const invalid = (c: Context) => c.json(INVALID, 400);

export const createApiRoutes = (deps: RelayApiDeps) =>
  new Hono()
    .onError((_error, c) => {
      deps.logger.error("relay-route-failed", { route: routePath(c, -1) });
      return c.json(INTERNAL, 500);
    })
    .use("*", async (c, next) => {
      await next();
      c.header("cache-control", "no-store");
      c.header("x-content-type-options", "nosniff");
    })
    .use(
      `${RELAY.apiPrefix}/*`,
      bodyLimit({ maxSize: RELAY.maxApiBodyBytes, onError: () => new Response(null, { status: 413 }) }),
    )
    .get(RELAY_ROUTES.storeSnapshot.path, (c) => c.json({ ok: true, value: deps.store.snapshot() } as const))
    .post(RELAY_ROUTES.storeMutate.path, async (c) => {
      const body = await readJson(c);
      return isStoreMutation(body) ? c.json(await deps.store.mutate(body)) : invalid(c);
    })
    .post(RELAY_ROUTES.speechRequest.path, async (c) => {
      const body = await readJson(c);
      if (!isSpeechTrigger(body)) return invalid(c);
      return c.json({ ok: true, value: deps.audio.toMeta(await deps.speech.request(body)) } as const);
    })
    .get(RELAY_ROUTES.speechAudio.path, (c) => {
      const wav = deps.audio.get(c.req.param("id"));
      return wav === null ? c.body(null, 404) : c.body(new Uint8Array(wav), 200, { "content-type": "audio/wav" });
    })
    .get(RELAY_ROUTES.weatherGet.path, async (c) => c.json(await deps.weather.get(c.req.query("refresh") === "1")))
    .get(RELAY_ROUTES.newsRaw.path, async (c) => c.json(await deps.news.fetch()))
    .get(RELAY_ROUTES.mcpInfo.path, async (c) => c.json({ ok: true, value: await deps.mcpInfo() } as const))
    .post(RELAY_ROUTES.mcpRegenerateToken.path, async (c) => c.json({ ok: true, value: await deps.mcpRegenerate() } as const))
    .post(RELAY_ROUTES.clientReady.path, (c) => c.json({ ok: true, value: { link: deps.clientReady().link } } as const))
    .post(RELAY_ROUTES.orcaSendChat.path, async (c) => {
      const body = await readJson(c);
      return isOrcaSendChatRequest(body) ? c.json(await deps.orcaSend.sendChat(body)) : invalid(c);
    })
    .post(RELAY_ROUTES.orcaAnswer.path, async (c) => {
      const body = await readJson(c);
      return isOrcaAnswerRequest(body) ? c.json(await deps.orcaSend.answer(body)) : invalid(c);
    })
    .post(RELAY_ROUTES.orcaSendTodo.path, async (c) => {
      const body = await readJson(c);
      return isOrcaSendTodoRequest(body) ? c.json(await deps.orcaSend.sendTodo(body)) : invalid(c);
    })
    .post(RELAY_ROUTES.orcaWatchChat.path, async (c) => {
      const body = await readJson(c);
      if (!isOrcaWatchChatRequest(body)) return invalid(c);
      deps.orcaWatch(body.chatId);
      return c.json(TRUE_RESULT);
    })
    .get(RELAY_ROUTES.placeLookupPostal.path, async (c) => {
      const query = { postal: c.req.query("postal") };
      return isPostalLookupRequest(query) ? c.json(await deps.postal.lookup(query.postal)) : invalid(c);
    })
    .get(RELAY_ROUTES.ttsInstallStatus.path, async (c) => c.json({ ok: true, value: await deps.ttsInstall.status() } as const))
    .post(RELAY_ROUTES.ttsInstallStart.path, async (c) => c.json(await deps.ttsInstall.start()))
    .post(RELAY_ROUTES.ttsInstallCancel.path, (c) => {
      deps.ttsInstall.cancel();
      return c.json(TRUE_RESULT);
    })
    .post(RELAY_ROUTES.ttsInstallRemove.path, async (c) => c.json(await deps.ttsInstall.remove()))
    .get(RELAY_ROUTES.modelList.path, async (c) => c.json({ ok: true, value: await deps.models.list() } as const));

export type RelayApiApp = ReturnType<typeof createApiRoutes>;
