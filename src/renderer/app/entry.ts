import { UI_ATTRIBUTE, UI_MARKS } from "../../contract/types";
import type { Json } from "../../contract/types";
import { fallbackEntry } from "../../shared/model/active";
import { createRng } from "../../shared/rng";
import { getPreloadApi } from "../bridge/api";
import { bootStage } from "../rig/stage";
import { createWebAudioPort } from "../speech/web-audio";
import { bootRenderer } from "./main";
import { createVersionedUrls } from "./versioned-url";

const HUD_ROOT_ID = "hud-root";

const versioned = createVersionedUrls();

const requireElement = <T extends Element>(element: T | null, name: string): T => {
  if (element === null) throw new Error(`index.html に ${name} が無い`);
  return element;
};

const loadJson = async (url: string): Promise<Json> => {
  try {
    const response = await fetch(url);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
};

const loadImage = async (url: string): Promise<TexImageSource | null> => {
  const image = new Image();
  try {
    image.setAttribute("src", versioned(url));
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
  background.setAttribute("src", fallbackEntry().backgroundUrl);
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
    bootStage: (model) =>
      bootStage(
        {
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
        },
        model,
      ),
    setBackground: (url) => background.setAttribute("src", versioned(url)),
  });
};

void start();
