import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import "@babylonjs/loaders/glTF/2.0";
import { GLTFLoaderAnimationStartMode } from "@babylonjs/loaders/glTF/glTFFileLoader";
import type { Result } from "../../contract/types";

export type LoadedGlb = { readonly container: AssetContainer; readonly root: TransformNode };

const GLTF_ROOT_NAME = "__root__";

const failed = { ok: false, code: "asset-load-failed" } as const;

export const loadGlb = async (scene: Scene, url: string, rootNode: string): Promise<Result<LoadedGlb, "asset-load-failed">> => {
  try {
    const response = await fetch(url);
    if (!response.ok) return failed;
    const container = await LoadAssetContainerAsync(new Uint8Array(await response.arrayBuffer()), scene, {
      pluginExtension: ".glb",
      pluginOptions: { gltf: { animationStartMode: GLTFLoaderAnimationStartMode.NONE } },
    });
    const root = container.rootNodes.find((node): node is TransformNode => node instanceof TransformNode && node.name === GLTF_ROOT_NAME);
    if (root === undefined || root.getDescendants(false, (node) => node.name === rootNode).length === 0) {
      container.dispose();
      return failed;
    }
    return { ok: true, value: { container, root } };
  } catch {
    return failed;
  }
};

export const mountGlb = (scene: Scene, { container, root }: LoadedGlb, name: string): TransformNode => {
  container.addAllToScene();
  const holder = new TransformNode(name, scene);
  root.setParent(holder);
  return holder;
};

export const placeAt = (holder: TransformNode, position: readonly [number, number, number], facingDeg: number): void => {
  holder.position.set(...position);
  holder.rotation.set(0, Math.PI - (facingDeg * Math.PI) / 180, 0);
};
