import { APP_PROTOCOL, ASSET_PATHS, UI_ATTRIBUTE, UI_MARKS } from "../../contract/types";
import type { Json } from "../../contract/types";
import { createRng } from "../../shared/rng";
import { getPreloadApi } from "../bridge/api";
import { bootStage } from "../rig/stage";
import { createWebAudioPort } from "../speech/web-audio";
import { bootRenderer } from "./main";

const HUD_ROOT_ID = "hud-root";

const ASSET_BASE = `${APP_PROTOCOL.scheme}://${APP_PROTOCOL.host}${APP_PROTOCOL.assetsPrefix}`;

const requireElement = <T extends Element>(element: T | null, name: string): T => {
  if (element === null) throw new Error(`index.html に ${name} が無い`);
  return element;
};

const loadJson = async (path: string): Promise<Json> => {
  try {
    const response = await fetch(`${ASSET_BASE}${path}`);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
};

const loadImage = async (path: string): Promise<TexImageSource | null> => {
  const image = new Image();
  image.setAttribute("src", `${ASSET_BASE}${path}`);
  try {
    await image.decode();
    return image;
  } catch {
    return null;
  }
};

export const start = async (): Promise<void> => {
  const canvas = requireElement(
    document.querySelector<HTMLCanvasElement>(`[${UI_ATTRIBUTE}="${UI_MARKS.canvas}"]`),
    UI_MARKS.canvas,
  );
  const background = requireElement(
    document.querySelector<HTMLImageElement>(`[${UI_ATTRIBUTE}="${UI_MARKS.roomBackground}"]`),
    UI_MARKS.roomBackground,
  );
  const hudRoot = requireElement(document.getElementById(HUD_ROOT_ID), HUD_ROOT_ID);
  background.setAttribute("src", `${ASSET_BASE}${ASSET_PATHS.roomBackground}`);
  await bootRenderer({
    api: getPreloadApi(),
    canvas,
    hudRoot,
    audio: createWebAudioPort(),
    rng: createRng(Date.now()),
    clock: () => new Date(),
    timers: {
      set: (callback, ms) => window.setTimeout(callback, ms),
      clear: (handle) => window.clearTimeout(handle),
    },
    bootStage: () =>
      bootStage({
        canvas,
        getContext: () => canvas.getContext("webgl2", { alpha: true, antialias: true, stencil: true, premultipliedAlpha: true }),
        assets: { loadJson, loadImage },
        frames: {
          requestFrame: (callback) => requestAnimationFrame(callback),
          cancelFrame: (handle) => cancelAnimationFrame(handle),
          pageVisible: () => document.visibilityState === "visible",
          onPageVisibility: (listener) => document.addEventListener("visibilitychange", listener),
        },
        devicePixelRatio: () => window.devicePixelRatio,
        onResize: (listener) => window.addEventListener("resize", listener),
      }),
  });
};

void start();
