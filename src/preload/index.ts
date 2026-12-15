import { contextBridge, ipcRenderer } from "electron";
import { IPC_EVENT, IPC_INVOKE, PRELOAD_GLOBAL } from "../contract/types";
import type { OrcaLinkState, PreloadApi, PresenceNotice, SpeechPayload, StoreData, TtsInstallStatus } from "../contract/types";

const subscribe =
  <T>(channel: string) =>
  (listener: (payload: T) => void): void => {
    ipcRenderer.on(channel, (_event, payload: T) => {
      listener(payload);
    });
  };

const subscribeRemovable =
  <T>(channel: string) =>
  (listener: (payload: T) => void): (() => void) => {
    const handler = (_event: object, payload: T): void => {
      listener(payload);
    };
    ipcRenderer.on(channel, handler);
    return () => {
      ipcRenderer.removeListener(channel, handler);
    };
  };

export const exposePreloadApi = (): void => {
  const api: PreloadApi = {
    storeSnapshot: () => ipcRenderer.invoke(IPC_INVOKE.storeSnapshot),
    storeMutate: (mutation) => ipcRenderer.invoke(IPC_INVOKE.storeMutate, mutation),
    speechRequest: (trigger) => ipcRenderer.invoke(IPC_INVOKE.speechRequest, trigger),
    weatherGet: (refresh) => ipcRenderer.invoke(IPC_INVOKE.weatherGet, refresh),
    newsRaw: () => ipcRenderer.invoke(IPC_INVOKE.newsRaw),
    mcpInfo: () => ipcRenderer.invoke(IPC_INVOKE.mcpInfo),
    mcpRegenerateToken: () => ipcRenderer.invoke(IPC_INVOKE.mcpRegenerateToken),
    windowHide: () => ipcRenderer.invoke(IPC_INVOKE.windowHide),
    rendererReady: () => ipcRenderer.invoke(IPC_INVOKE.rendererReady),
    orcaOpen: () => ipcRenderer.invoke(IPC_INVOKE.orcaOpen),
    orcaSendChat: (request) => ipcRenderer.invoke(IPC_INVOKE.orcaSendChat, request),
    orcaAnswer: (request) => ipcRenderer.invoke(IPC_INVOKE.orcaAnswer, request),
    orcaSendTodo: (request) => ipcRenderer.invoke(IPC_INVOKE.orcaSendTodo, request),
    orcaWatchChat: (request) => ipcRenderer.invoke(IPC_INVOKE.orcaWatchChat, request),
    placeLookupPostal: (request) => ipcRenderer.invoke(IPC_INVOKE.placeLookupPostal, request),
    ttsInstallStatus: () => ipcRenderer.invoke(IPC_INVOKE.ttsInstallStatus),
    ttsInstallStart: () => ipcRenderer.invoke(IPC_INVOKE.ttsInstallStart),
    ttsInstallCancel: () => ipcRenderer.invoke(IPC_INVOKE.ttsInstallCancel),
    ttsInstallRemove: () => ipcRenderer.invoke(IPC_INVOKE.ttsInstallRemove),
    modelList: () => ipcRenderer.invoke(IPC_INVOKE.modelList),
    modelOpenFolder: () => ipcRenderer.invoke(IPC_INVOKE.modelOpenFolder),
    onTtsInstallChanged: subscribeRemovable<TtsInstallStatus>(IPC_EVENT.ttsInstallChanged),
    onLinkChanged: subscribe<OrcaLinkState>(IPC_EVENT.linkChanged),
    onPresenceChanged: subscribe<PresenceNotice>(IPC_EVENT.presenceChanged),
    onStoreChanged: subscribe<StoreData>(IPC_EVENT.storeChanged),
    onSpeechPush: subscribe<SpeechPayload>(IPC_EVENT.speechPush),
  };
  contextBridge.exposeInMainWorld(PRELOAD_GLOBAL, api);
};

exposePreloadApi();
