import { APP_PROTOCOL, ASSET_PATHS, DEFAULT_RENDER_BACKEND, UI_ATTRIBUTE, UI_MARKS } from "../../contract/types";
import type { Json } from "../../contract/types";
import { createRng } from "../../shared/rng";
import { getPreloadApi } from "../bridge/api";
import { webgl2EngineFactory } from "../scene/engine";
import { bootScene } from "../scene/scene-boot";
import { createWebAudioPort } from "../speech/web-audio";
import { bootRenderer } from "./main";

const HUD_ROOT_ID = "hud-root";

const ASSET_BASE = `${APP_PROTOCOL.scheme}://${APP_PROTOCOL.host}${APP_PROTOCOL.assetsPrefix}`;

const requireElement = <T extends Element>(element: T | null, name: string): T => {
  if (element === null) throw new Error(`index.html に ${name} が無い`);
  return element;
};

const loadLayout = async (): Promise<Json> => {
  try {
    const response = await fetch(`${ASSET_BASE}${ASSET_PATHS.layout}`);
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
};

export const start = async (): Promise<void> => {
  const canvas = requireElement(
    document.querySelector<HTMLCanvasElement>(`[${UI_ATTRIBUTE}="${UI_MARKS.canvas}"]`),
    UI_MARKS.canvas,
  );
  const hudRoot = requireElement(document.getElementById(HUD_ROOT_ID), HUD_ROOT_ID);
  await bootRenderer({
    api: getPreloadApi(),
    canvas,
    hudRoot,
    audio: createWebAudioPort(),
    rng: createRng(Date.now()),
    clock: () => new Date(),
    bootScene: () =>
      bootScene({
        createEngine: () => webgl2EngineFactory.create(canvas, DEFAULT_RENDER_BACKEND),
        assetBase: ASSET_BASE,
        loadLayout,
      }),
  });
};

void start();
