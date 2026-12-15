import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";

export const setAlwaysActive = (mesh: AbstractMesh): void => {
  // @ignore-next-line no-object-mutation
  mesh.alwaysSelectAsActiveMesh = true;
};
