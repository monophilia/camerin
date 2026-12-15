import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { MorphTarget } from "@babylonjs/core/Morph/morphTarget";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, onTestFinished } from "vitest";
import { writeMorphInfluence } from "../../src/renderer/shared/babylon/morph-influence";

const makeTarget = (): MorphTarget => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  onTestFinished(() => {
    scene.dispose();
    engine.dispose();
  });
  return new MorphTarget("mouth_a", 0, scene);
};

const read = (target: MorphTarget, value: number): number => {
  writeMorphInfluence(target, value);
  return target.influence;
};

describe("scene-governor", () => {
  it("ts-morph-write: モーフの影響度は 0 以上 1 以下に収めて書かれる", () => {
    const target = makeTarget();
    expect([read(target, 0.4), read(target, 1.7), read(target, -1)]).toEqual([0.4, 1, 0]);
  });
});
