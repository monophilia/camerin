import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Scene } from "@babylonjs/core/scene";
import type { Json, Result, SceneBootFailure, SceneHandles } from "../../contract/types";
import { parseRoomLayout } from "../../shared/guards/layout";
import { configureMeshoptDecoder } from "../shared/babylon/meshopt-decoder";
import { createCharacterRig } from "./character-rig";
import { isCharacterHit } from "./pick";
import { createRenderGovernor } from "./render-governor";
import { loadRoom } from "./room";

type BootDeps = {
  readonly createEngine: () => Result<AbstractEngine, "render-backend-unsupported">;
  readonly assetBase: string;
  readonly loadLayout: () => Promise<Json>;
};

const watchResize = (engine: AbstractEngine): void => {
  if (typeof window === "undefined") return;
  window.addEventListener("resize", () => engine.resize());
};

const assemble = async (engine: AbstractEngine, deps: BootDeps): Promise<Result<SceneHandles, SceneBootFailure>> => {
  configureMeshoptDecoder();
  const layout = parseRoomLayout(await deps.loadLayout());
  if (!layout.ok) return layout;
  const scene = new Scene(engine);
  const room = await loadRoom(scene, layout.value, deps.assetBase);
  if (!room.ok) return room;
  const character = await createCharacterRig(scene, deps.assetBase);
  if (!character.ok) return character;
  character.value.port.setPose(layout.value.frontSpot);
  watchResize(engine);
  return {
    ok: true,
    value: {
      layout: layout.value,
      rig: character.value.port,
      playNodeClip: room.value.playNodeClip,
      isCharacterHit: (x, y) => isCharacterHit(scene, x, y, character.value.meshes),
      aspect: room.value.aspect,
      ...createRenderGovernor(engine, scene),
    },
  };
};

export const bootScene = async (deps: BootDeps): Promise<Result<SceneHandles, SceneBootFailure>> => {
  const created = deps.createEngine();
  if (!created.ok) return created;
  const result = await assemble(created.value, deps);
  if (!result.ok) created.value.dispose();
  return result;
};
