import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, onTestFinished } from "vitest";
import { resolveBackend } from "../../../src/renderer/scene/backend";
import { pixelRatio, shouldRender } from "../../../src/renderer/scene/render-governor";
import { setAlwaysActive } from "../../../src/renderer/shared/babylon/always-active";

const makeScene = (): Scene => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  onTestFinished(() => {
    scene.dispose();
    engine.dispose();
  });
  return scene;
};

describe("scene-base", () => {
  it("ts-backend-select: webgl2 は通り、webgpu は render-backend-unsupported", () => {
    expect([resolveBackend("webgl2"), resolveBackend("webgpu")]).toEqual([
      { ok: true, value: "webgl2" },
      { ok: false, code: "render-backend-unsupported" },
    ]);
  });

  it("ts-governor-interval: 待機は 33 ミリ秒では描かず 34 ミリ秒で描く。動作中は 16 ミリ秒では描かず 17 ミリ秒で描く", () => {
    expect([
      shouldRender(33, 0, "idle"),
      shouldRender(34, 0, "idle"),
      shouldRender(16, 0, "active"),
      shouldRender(17, 0, "active"),
    ]).toEqual([false, true, false, true]);
  });

  it("ts-governor-ratio: 解像度の倍率は、電源接続中は 1.5 まで、バッテリー中は 1.0", () => {
    expect([pixelRatio(2, false), pixelRatio(1, false), pixelRatio(2, true)]).toEqual([1.5, 1, 1]);
  });

  it("ts-always-active: setAlwaysActive を呼んだメッシュは、常に描画の対象にする指定が true になる", () => {
    const mesh = new Mesh("body", makeScene());
    const before = mesh.alwaysSelectAsActiveMesh;
    setAlwaysActive(mesh);
    expect([before, mesh.alwaysSelectAsActiveMesh]).toEqual([false, true]);
  });
});
