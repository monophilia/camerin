import { contextBridge, ipcRenderer } from "electron";
import { IPC_EVENT, IPC_INVOKE, PRELOAD_GLOBAL } from "../contract/types";
import type { OrcaLinkState, PreloadApi, PresenceNotice, SpeechPayload, StoreData } from "../contract/types";

const subscribe =
  <T>(channel: string) =>
  (listener: (payload: T) => void): void => {
    ipcRenderer.on(channel, (_event, payload: T) => {
      listener(payload);
    });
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
    onLinkChanged: subscribe<OrcaLinkState>(IPC_EVENT.linkChanged),
    onPresenceChanged: subscribe<PresenceNotice>(IPC_EVENT.presenceChanged),
    onStoreChanged: subscribe<StoreData>(IPC_EVENT.storeChanged),
    onSpeechPush: subscribe<SpeechPayload>(IPC_EVENT.speechPush),
  };
  contextBridge.exposeInMainWorld(PRELOAD_GLOBAL, api);
};

exposePreloadApi();
