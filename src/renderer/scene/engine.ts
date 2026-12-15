import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Engine } from "@babylonjs/core/Engines/engine";
import type { RenderEngineFactory } from "../../contract/types";
import { resolveBackend } from "./backend";

export const webgl2EngineFactory: RenderEngineFactory<AbstractEngine> = {
  create: (canvas, backend) => {
    const resolved = resolveBackend(backend);
    return resolved.ok ? { ok: true, value: new Engine(canvas) } : resolved;
  },
};
