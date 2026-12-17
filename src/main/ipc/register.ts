import { APP_PROTOCOL, IPC_INVOKE } from "../../contract/types";
import type {
  FeedFailure,
  FeedProvider,
  IpcFailure,
  IpcReply,
  Json,
  McpInfo,
  ModelCatalog,
  ModelFolderFailure,
  OrcaFailure,
  PostalLookupPort,
  RawFeed,
  RendererBoot,
  Result,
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
import { isBoolean } from "../../shared/guards/primitives";
import type { OrcaSend } from "../services/orca-send";
import type { SpeechService } from "../services/speech";
import type { StoreService } from "../services/store-service";
import type { TtsInstall } from "../services/tts-install";

export type IpcDeps = {
  readonly store: Pick<StoreService, "snapshot" | "mutate">;
  readonly speech: Pick<SpeechService, "request">;
  readonly weather: { get(refresh: boolean): Promise<Result<WeatherView, FeedFailure>> };
  readonly news: FeedProvider<readonly RawFeed[]>;
  readonly orcaSend: OrcaSend;
  readonly postalLookup: PostalLookupPort;
  readonly ttsInstall: Pick<TtsInstall, "status" | "start" | "cancel" | "remove">;
  readonly models: {
    list(): Promise<ModelCatalog>;
    openFolder(): Promise<Result<true, ModelFolderFailure>>;
  };
  mcpInfo(): Promise<McpInfo>;
  mcpRegenerateToken(): Promise<McpInfo>;
  windowHide(): void;
  rendererReady(): RendererBoot;
  orcaOpen(): Promise<Result<true, OrcaFailure>>;
  orcaWatchChat(chatId: string | null): void;
};

export type IpcSenderEvent = { readonly senderFrame: { readonly url: string } | null };

export type IpcRegistrar = {
  handle(channel: string, listener: (event: IpcSenderEvent, payload: Json) => Promise<IpcReply>): void;
};

type Route = (payload: Json) => Promise<IpcReply>;

type Routes = Readonly<Record<(typeof IPC_INVOKE)[keyof typeof IPC_INVOKE], Route>>;

const FORBIDDEN: Result<never, IpcFailure> = { ok: false, code: "ipc-forbidden-sender" };
const INVALID: Result<never, IpcFailure> = { ok: false, code: "ipc-invalid-payload" };

const routesOf = (deps: IpcDeps): Routes => ({
  [IPC_INVOKE.storeSnapshot]: async () => deps.store.snapshot(),
  [IPC_INVOKE.storeMutate]: async (payload) => (isStoreMutation(payload) ? deps.store.mutate(payload) : INVALID),
  [IPC_INVOKE.speechRequest]: async (payload) =>
    isSpeechTrigger(payload) ? { ok: true, value: await deps.speech.request(payload) } : INVALID,
  [IPC_INVOKE.weatherGet]: async (payload) => (isBoolean(payload) ? deps.weather.get(payload) : INVALID),
  [IPC_INVOKE.newsRaw]: async () => deps.news.fetch(),
  [IPC_INVOKE.mcpInfo]: async () => deps.mcpInfo(),
  [IPC_INVOKE.mcpRegenerateToken]: async () => deps.mcpRegenerateToken(),
  [IPC_INVOKE.windowHide]: async () => {
    deps.windowHide();
    return null;
  },
  [IPC_INVOKE.rendererReady]: async () => deps.rendererReady(),
  [IPC_INVOKE.orcaOpen]: async () => deps.orcaOpen(),
  [IPC_INVOKE.orcaSendChat]: async (payload) => (isOrcaSendChatRequest(payload) ? deps.orcaSend.sendChat(payload) : INVALID),
  [IPC_INVOKE.orcaAnswer]: async (payload) => (isOrcaAnswerRequest(payload) ? deps.orcaSend.answer(payload) : INVALID),
  [IPC_INVOKE.orcaSendTodo]: async (payload) => (isOrcaSendTodoRequest(payload) ? deps.orcaSend.sendTodo(payload) : INVALID),
  [IPC_INVOKE.orcaWatchChat]: async (payload) => {
    if (!isOrcaWatchChatRequest(payload)) return INVALID;
    deps.orcaWatchChat(payload.chatId);
    return null;
  },
  [IPC_INVOKE.placeLookupPostal]: async (payload) =>
    isPostalLookupRequest(payload) ? deps.postalLookup.lookup(payload.postal) : INVALID,
  [IPC_INVOKE.ttsInstallStatus]: async () => ({ ok: true, value: await deps.ttsInstall.status() }),
  [IPC_INVOKE.ttsInstallStart]: async () => deps.ttsInstall.start(),
  [IPC_INVOKE.ttsInstallCancel]: async () => {
    deps.ttsInstall.cancel();
    return { ok: true, value: true };
  },
  [IPC_INVOKE.ttsInstallRemove]: async () => deps.ttsInstall.remove(),
  [IPC_INVOKE.modelList]: async () => deps.models.list(),
  [IPC_INVOKE.modelOpenFolder]: async () => deps.models.openFolder(),
});

export const registerIpc = (ipc: IpcRegistrar, deps: IpcDeps): void => {
  for (const [channel, route] of Object.entries(routesOf(deps))) {
    ipc.handle(channel, async (event, payload) => (event.senderFrame?.url === APP_PROTOCOL.entry ? route(payload) : FORBIDDEN));
  }
};
