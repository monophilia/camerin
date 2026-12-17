import { PRELOAD_GLOBAL } from "../../contract/types";
import type { PreloadApi } from "../../contract/types";

declare global {
  interface Window {
    readonly [PRELOAD_GLOBAL]?: PreloadApi;
  }
}

export const getPreloadApi = (): PreloadApi => {
  const api = window[PRELOAD_GLOBAL];
  if (api === undefined) throw new Error("PreloadApi is not exposed on window");
  return api;
};
