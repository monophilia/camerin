import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import type { LayoutNode, Result, RoomLayout } from "../../contract/types";
import { loadGlb, mountGlb, placeAt } from "./glb";
import type { LoadedGlb } from "./glb";

type Room = { playNodeClip(nodeId: string, clip: string): void; aspect(): number };

type LoadedNode = { readonly node: LayoutNode; readonly glb: LoadedGlb };

class RoomCamera extends FreeCamera {
  constructor(scene: Scene, position: Vector3, verticalFovDeg: number) {
    super("room-camera", position, scene);
    this.fov = (verticalFovDeg * Math.PI) / 180;
  }
}

const loadNodes = async (
  scene: Scene,
  nodes: readonly LayoutNode[],
  assetBase: string,
): Promise<Result<readonly LoadedNode[], "asset-load-failed">> => {
  const [node, ...rest] = nodes;
  if (node === undefined) return { ok: true, value: [] };
  const glb = await loadGlb(scene, `${assetBase}${node.model}`, node.rootNode);
  if (!glb.ok) return glb;
  const others = await loadNodes(scene, rest, assetBase);
  if (!others.ok) {
    glb.value.container.dispose();
    return others;
  }
  return { ok: true, value: [{ node, glb: glb.value }, ...others.value] };
};

const placeNode = (scene: Scene, { node, glb }: LoadedNode): readonly [string, ReadonlyMap<string, AnimationGroup>] => {
  placeAt(mountGlb(scene, glb, `${node.id}-placement`), node.position, node.rotationYDeg);
  return [node.id, new Map(glb.container.animationGroups.map((group) => [group.name, group] as const))];
};

export const loadRoom = async (scene: Scene, layout: RoomLayout, assetBase: string): Promise<Result<Room, "asset-load-failed">> => {
  const loaded = await loadNodes(scene, layout.nodes, assetBase);
  if (!loaded.ok) return loaded;
  const clipsByNode = new Map(loaded.value.map((entry) => placeNode(scene, entry)));
  const camera = new RoomCamera(scene, new Vector3(...layout.camera.position), layout.camera.verticalFovDeg);
  camera.setTarget(new Vector3(...layout.camera.target));
  return {
    ok: true,
    value: {
      playNodeClip: (nodeId, clip) => {
        clipsByNode.get(nodeId)?.get(clip)?.start(false, 1);
      },
      aspect: () => scene.getEngine().getAspectRatio(camera),
    },
  };
};
