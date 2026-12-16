import { UI_ATTRIBUTE, UI_MARKS } from "../../contract/types";
import type { Json, PlatformPort, RoomApi } from "../../contract/types";
import { createRng } from "../../shared/rng";
import { createRelayClient } from "../bridge/relay-client";
import { bootStage } from "../rig/stage";
import { createWebAudioPort } from "../speech/web-audio";
import { bootRenderer } from "./main";

export type StartDeps = {
  createPlatform(): Promise<PlatformPort>;
};

const HUD_ROOT_ID = "hud-root";

const requireElement = <T extends Element>(element: T | null, name: string): T => {
  if (element === null) throw new Error(`index.html に ${name} が無い`);
  return element;
};

const loadJson = async (api: RoomApi, path: string): Promise<Json> => {
  const reply = await api.fetchAsset(path);
  if (!reply.ok) return null;
  try {
    return JSON.parse(await reply.value.text());
  } catch {
    return null;
  }
};

const loadImage = async (api: RoomApi, path: string): Promise<TexImageSource | null> => {
  const reply = await api.fetchAsset(path);
  if (!reply.ok) return null;
  return createImageBitmap(reply.value).catch(() => null);
};

const revokeBrokenBackground = (background: HTMLImageElement): void => {
  const src = background.getAttribute("src");
  if (src !== null && src.startsWith("blob:")) URL.revokeObjectURL(src);
};

export const startRenderer = async (deps: StartDeps): Promise<void> => {
  const canvas = requireElement(
    document.querySelector<HTMLCanvasElement>(`[${UI_ATTRIBUTE}="${UI_MARKS.canvas}"]`),
    UI_MARKS.canvas,
  );
  const background = requireElement(
    document.querySelector<HTMLImageElement>(`[${UI_ATTRIBUTE}="${UI_MARKS.roomBackground}"]`),
    UI_MARKS.roomBackground,
  );
  const hudRoot = requireElement(document.getElementById(HUD_ROOT_ID), HUD_ROOT_ID);
  background.addEventListener("error", () => revokeBrokenBackground(background));
  const timers = {
    set: (callback: () => void, ms: number) => window.setTimeout(callback, ms),
    clear: (handle: number) => window.clearTimeout(handle),
  };
  const platform = await deps.createPlatform();
  const client = await createRelayClient({ platform, timers });
  const { api } = client;
  await bootRenderer({
    api,
    platform,
    reconnect: () => client.reconnect(),
    canvas,
    hudRoot,
    audio: createWebAudioPort(),
    rng: createRng(Date.now()),
    clock: () => new Date(),
    timers,
    bootStage: (model) =>
      bootStage(
        {
          canvas,
          getContext: () => canvas.getContext("webgl2", { alpha: true, antialias: true, stencil: true, premultipliedAlpha: true }),
          assets: { loadJson: (path) => loadJson(api, path), loadImage: (path) => loadImage(api, path) },
          frames: {
            requestFrame: (callback) => requestAnimationFrame(callback),
            cancelFrame: (handle) => cancelAnimationFrame(handle),
            pageVisible: () => document.visibilityState === "visible",
            onPageVisibility: (listener) => document.addEventListener("visibilitychange", listener),
          },
          devicePixelRatio: () => window.devicePixelRatio,
          onResize: (listener) => window.addEventListener("resize", listener),
        },
        model,
      ),
    setBackground: (url) => background.setAttribute("src", url),
  });
};
