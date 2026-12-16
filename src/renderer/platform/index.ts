import type { PlatformPort } from "../../contract/types";
import { createTauriPlatform } from "./tauri";
import { createWebPlatform } from "./web";

export const createPlatform = async (): Promise<PlatformPort> =>
  __CAMERIN_PLATFORM__ === "web" ? createWebPlatform(window) : createTauriPlatform();
