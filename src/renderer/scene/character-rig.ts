import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { MorphTarget } from "@babylonjs/core/Morph/morphTarget";
import type { Scene } from "@babylonjs/core/scene";
import { ASSET_PATHS, CHARACTER_ASSET, CHARACTER_CLIPS, LOCOMOTION, VISEMES } from "../../contract/types";
import type { CharacterClip, CharacterRigPort, Result } from "../../contract/types";
import { setAlwaysActive } from "../shared/babylon/always-active";
import { writeMorphInfluence } from "../shared/babylon/morph-influence";
import { loadGlb, mountGlb, placeAt } from "./glb";

type Character = { readonly port: CharacterRigPort; readonly meshes: readonly AbstractMesh[] };

type Fade = { readonly from: AnimationGroup; readonly to: AnimationGroup; readonly elapsedSec: number };

const MS_PER_SECOND = 1000;

const REQUIRED_MORPHS: readonly string[] = [...VISEMES, CHARACTER_ASSET.blinkMorph];

const morphTargetsOf = (meshes: readonly AbstractMesh[]): readonly MorphTarget[] =>
  meshes.flatMap(({ morphTargetManager }) =>
    morphTargetManager === null ? [] : Array.from({ length: morphTargetManager.numTargets }, (_, index) => morphTargetManager.getTarget(index)),
  );

const isComplete = (groups: ReadonlyMap<string, AnimationGroup>, targets: readonly MorphTarget[]): boolean => {
  const morphNames = new Set(targets.map((target) => target.name));
  return Object.keys(CHARACTER_CLIPS).every((clip) => groups.has(clip)) && REQUIRED_MORPHS.every((name) => morphNames.has(name));
};

const createPlayback = (scene: Scene, groups: ReadonlyMap<string, AnimationGroup>): Pick<CharacterRigPort, "playLoop" | "playOnce" | "clipFinished"> => {
  const playing: { current: AnimationGroup | null } = { current: null };
  const fade: { current: Fade | null } = { current: null };
  const finished = new Set<CharacterClip>();

  const settleFade = (): void => {
    const pending = fade.current;
    if (pending === null) return;
    pending.from.stop();
    pending.to.setWeightForAllAnimatables(1);
    fade.current = null;
  };

  const advanceFade = (): void => {
    const pending = fade.current;
    if (pending === null) return;
    const elapsedSec = pending.elapsedSec + scene.deltaTime / MS_PER_SECOND;
    if (elapsedSec >= LOCOMOTION.crossfadeSec) {
      settleFade();
      return;
    }
    const ratio = elapsedSec / LOCOMOTION.crossfadeSec;
    pending.from.setWeightForAllAnimatables(1 - ratio);
    pending.to.setWeightForAllAnimatables(ratio);
    fade.current = { ...pending, elapsedSec };
  };

  const play = (clip: CharacterClip, loop: boolean): AnimationGroup | null => {
    const next = groups.get(clip);
    if (next === undefined) return null;
    settleFade();
    const previous = playing.current;
    playing.current = next;
    next.start(loop, 1);
    if (previous === null || previous === next) return next;
    previous.setWeightForAllAnimatables(1);
    next.setWeightForAllAnimatables(0);
    fade.current = { from: previous, to: next, elapsedSec: 0 };
    return next;
  };

  scene.onAfterAnimationsObservable.add(advanceFade);

  return {
    playLoop: (clip) => {
      play(clip, true);
    },
    playOnce: (clip) => {
      finished.delete(clip);
      play(clip, false)?.onAnimationGroupEndObservable.addOnce(() => finished.add(clip));
    },
    clipFinished: (clip) => finished.has(clip),
  };
};

const createMorphWriter = (targets: readonly MorphTarget[]): ((name: string, value: number) => void) => (name, value) => {
  for (const target of targets.filter((candidate) => candidate.name === name)) writeMorphInfluence(target, value);
};

const createPort = (
  scene: Scene,
  holder: TransformNode,
  groups: ReadonlyMap<string, AnimationGroup>,
  targets: readonly MorphTarget[],
): CharacterRigPort => {
  const write = createMorphWriter(targets);
  return {
    ...createPlayback(scene, groups),
    setPose: ({ x, z, facingDeg }) => placeAt(holder, [x, 0, z], facingDeg),
    setVisemes: (weights) => {
      for (const viseme of VISEMES) write(viseme, weights[viseme]);
    },
    setExpression: (expression) => {
      for (const [name, morph] of Object.entries(CHARACTER_ASSET.expressionMorphs)) write(morph, name === expression ? 1 : 0);
    },
    setBlink: (closed) => write(CHARACTER_ASSET.blinkMorph, closed),
  };
};

export const createCharacterRig = async (scene: Scene, assetBase: string): Promise<Result<Character, "asset-load-failed">> => {
  const glb = await loadGlb(scene, `${assetBase}${ASSET_PATHS.character}`, CHARACTER_ASSET.rootNode);
  if (!glb.ok) return glb;
  const { container, root } = glb.value;
  const groups = new Map(container.animationGroups.map((group) => [group.name, group] as const));
  const targets = morphTargetsOf(container.meshes);
  if (!isComplete(groups, targets)) {
    container.dispose();
    return { ok: false, code: "asset-load-failed" };
  }
  const holder = mountGlb(scene, glb.value, "character-placement");
  const meshes = container.meshes.filter((mesh) => mesh !== root);
  for (const mesh of meshes.filter((candidate) => candidate.skeleton !== null)) setAlwaysActive(mesh);
  return { ok: true, value: { port: createPort(scene, holder, groups, targets), meshes } };
};
