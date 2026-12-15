import { APP_PROTOCOL, IPC_INVOKE } from "../../contract/types";
import type {
  FeedFailure,
  FeedProvider,
  IpcFailure,
  IpcReply,
  Json,
  McpInfo,
  OrcaFailure,
  RawFeed,
  RendererBoot,
  Result,
  WeatherView,
} from "../../contract/types";
import { isSpeechTrigger, isStoreMutation } from "../../shared/guards/ipc";
import { isBoolean } from "../../shared/guards/primitives";
import type { SpeechService } from "../services/speech";
import type { StoreService } from "../services/store-service";

export type IpcDeps = {
  readonly store: Pick<StoreService, "snapshot" | "mutate">;
  readonly speech: Pick<SpeechService, "request">;
  readonly weather: { get(refresh: boolean): Promise<Result<WeatherView, FeedFailure>> };
  readonly news: FeedProvider<readonly RawFeed[]>;
  mcpInfo(): Promise<McpInfo>;
  mcpRegenerateToken(): Promise<McpInfo>;
  windowHide(): void;
  rendererReady(): RendererBoot;
  orcaOpen(): Promise<Result<true, OrcaFailure>>;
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
});

export const registerIpc = (ipc: IpcRegistrar, deps: IpcDeps): void => {
  for (const [channel, route] of Object.entries(routesOf(deps))) {
    ipc.handle(channel, async (event, payload) => (event.senderFrame?.url === APP_PROTOCOL.entry ? route(payload) : FORBIDDEN));
  }
};
