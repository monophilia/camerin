import type { MorphTarget } from "@babylonjs/core/Morph/morphTarget";

export const writeMorphInfluence = (target: MorphTarget, value: number): void => {
  // @ignore-next-line no-object-mutation
  target.influence = Math.min(1, Math.max(0, value));
};
