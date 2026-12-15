import "@babylonjs/core/Culling/ray";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";

export const isCharacterHit = (scene: Scene, x: number, y: number, meshes: readonly AbstractMesh[]): boolean => {
  for (const mesh of meshes.filter((candidate) => candidate.skeleton !== null)) {
    mesh.refreshBoundingInfo({ applySkeleton: true });
  }
  return scene.pick(x, y, (mesh) => meshes.includes(mesh)).hit;
};
