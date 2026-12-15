import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Node } from "@babylonjs/core/node";
import type { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, onTestFinished } from "vitest";
import { ASSET_PATHS, DEFAULT_ROOM_LAYOUT, NAVIGATION } from "../../src/contract/types";
import type { Json, Result, SceneBootFailure, SceneHandles } from "../../src/contract/types";
import { bootScene } from "../../src/renderer/scene/scene-boot";
import { startFixtureServer } from "../helpers/fixture-server";

const RENDER_SIZE = { width: 1280, height: 800 } as const;
const SCREEN_CENTER = { x: 640, y: 400 } as const;
const POLL_MS = 10;
const HIDDEN_OBSERVE_MS = 150;
const LOOP_WAIT_MS = 2000;

const makeEngine = (): AbstractEngine => {
  const engine = new NullEngine({
    renderWidth: RENDER_SIZE.width,
    renderHeight: RENDER_SIZE.height,
    textureSize: 512,
    deterministicLockstep: false,
    lockstepMaxSteps: 4,
  });
  onTestFinished(() => {
    if (!engine.isDisposed) engine.dispose();
  });
  return engine;
};

const startBases = async (): Promise<{ readonly good: string; readonly broken: string }> => {
  const origin = await startFixtureServer();
  return { good: `${origin}/assets/`, broken: `${origin}/assets-broken/` };
};

const layoutOf =
  (assetBase: string) =>
  async (): Promise<Json> =>
    (await fetch(`${assetBase}${ASSET_PATHS.layout}`)).json();

const engineOf = (engine: AbstractEngine): (() => Result<AbstractEngine, "render-backend-unsupported">) => () => ({
  ok: true,
  value: engine,
});

const sceneOf = (engine: AbstractEngine): Scene => {
  const [scene] = engine.scenes;
  if (scene === undefined) throw new Error("エンジンにシーンが作られていない");
  return scene;
};

const handlesOf = (result: Result<SceneHandles, SceneBootFailure>): SceneHandles => {
  if (!result.ok) throw new Error(`シーンの起動に失敗: ${result.code}`);
  return result.value;
};

const round = (value: number): number => Math.round(value * 1000) / 1000 + 0;

const rounded = (vector: Vector3): readonly number[] => [vector.x, vector.y, vector.z].map(round);

const lineage = (node: Node): readonly Node[] => (node.parent === null ? [node] : [...lineage(node.parent), node]);

const worldPosition = (node: Node | null | undefined): Vector3 | null => {
  if (!(node instanceof TransformNode)) return null;
  for (const member of lineage(node)) {
    if (member instanceof TransformNode) member.computeWorldMatrix(true);
  }
  return node.getAbsolutePosition().clone();
};

const absolute = (scene: Scene, name: string): readonly number[] | null => {
  const position = worldPosition(scene.getTransformNodeByName(name));
  return position === null ? null : rounded(position);
};

const front = (scene: Scene, rootName: string): readonly number[] | null => {
  const root = scene.getTransformNodeByName(rootName);
  const from = worldPosition(root);
  const to = worldPosition(root?.getChildren((child) => child.name === "FrontMarker")[0]);
  return from === null || to === null ? null : rounded(to.subtract(from));
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const waitUntil = async (done: () => boolean, timeoutMs: number): Promise<void> => {
  if (done() || timeoutMs <= 0) return;
  await sleep(POLL_MS);
  await waitUntil(done, timeoutMs - POLL_MS);
};

describe("scene-boot", () => {
  it("ts-scene-boot-ok: テスト用アセットでシーンが起動し、配置は既定のもので、キャラクターが正面の位置にカメラ側を向いて立ち、画面の中央で当たる", async () => {
    const bases = await startBases();
    const engine = makeEngine();

    const handles = await bootScene({ createEngine: engineOf(engine), assetBase: bases.good, loadLayout: layoutOf(bases.good) });

    const scene = sceneOf(engine);
    expect([
      handles.ok && handles.value.layout.frontSpot,
      absolute(scene, "CharacterRoot"),
      front(scene, "CharacterRoot"),
      handles.ok && handles.value.isCharacterHit(SCREEN_CENTER.x, SCREEN_CENTER.y),
    ]).toEqual([DEFAULT_ROOM_LAYOUT.frontSpot, [0.125, 0, 0.625], [0, 0, -1], true]);
  });

  it("ts-scene-boot-failures: 配置の JSON が形に合わないと layout-invalid、クリップを欠いたアセットは asset-load-failed、エンジンを作れないと render-backend-unsupported", async () => {
    const bases = await startBases();
    const created: AbstractEngine[] = [];
    const createEngine = (): Result<AbstractEngine, "render-backend-unsupported"> => {
      const engine = makeEngine();
      created.push(engine);
      return { ok: true, value: engine };
    };
    const oversizedGrid = async (): Promise<Json> => ({
      ...DEFAULT_ROOM_LAYOUT,
      grid: { ...DEFAULT_ROOM_LAYOUT.grid, cols: NAVIGATION.maxCols + 1 },
    });

    const results = [
      await bootScene({ createEngine, assetBase: bases.good, loadLayout: oversizedGrid }),
      await bootScene({ createEngine, assetBase: bases.broken, loadLayout: layoutOf(bases.broken) }),
      await bootScene({
        createEngine: () => ({ ok: false, code: "render-backend-unsupported" }),
        assetBase: bases.good,
        loadLayout: layoutOf(bases.good),
      }),
    ];

    expect(results.map((result) => (result.ok ? "ok" : result.code))).toEqual([
      "layout-invalid",
      "asset-load-failed",
      "render-backend-unsupported",
    ]);
    expect(created.map((engine) => engine.isDisposed)).toEqual([true, true]);
  });

  it("ts-scene-boot-hidden: setVisible(false) の間は frame が呼ばれず、true に戻すと呼ばれる", async () => {
    const bases = await startBases();
    const engine = makeEngine();
    const handles = handlesOf(await bootScene({ createEngine: engineOf(engine), assetBase: bases.good, loadLayout: layoutOf(bases.good) }));
    const frames = { current: 0 };

    handles.run(() => {
      frames.current += 1;
      return "idle";
    });
    await waitUntil(() => frames.current > 0, LOOP_WAIT_MS);
    handles.setVisible(false);
    const framesAtHide = frames.current;
    await sleep(HIDDEN_OBSERVE_MS);
    const framesWhileHidden = frames.current - framesAtHide;
    handles.setVisible(true);
    await waitUntil(() => frames.current > framesAtHide, LOOP_WAIT_MS);
    const framesAfterShow = frames.current - framesAtHide;

    expect([framesWhileHidden, framesAfterShow > 0]).toEqual([0, true]);
  });
});
