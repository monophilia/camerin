import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Viewport } from "@babylonjs/core/Maths/math.viewport";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Node } from "@babylonjs/core/node";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, onTestFinished } from "vitest";
import { DEFAULT_ROOM_LAYOUT, PEEK_GEOMETRY, SIT_GEOMETRY } from "../../src/contract/types";
import type { CharacterRigPort, Pose, RoomLayout } from "../../src/contract/types";
import { createCharacterRig } from "../../src/renderer/scene/character-rig";
import { isCharacterHit } from "../../src/renderer/scene/pick";
import { loadRoom } from "../../src/renderer/scene/room";
import { startFixtureServer } from "../helpers/fixture-server";

const RENDER_SIZE = { width: 1280, height: 800 } as const;
const SCREEN_CENTER = { x: 640, y: 400 } as const;
const SCREEN_CORNER = { x: 20, y: 20 } as const;
const FRAME_LIMIT = 400;
const CHAIR_APPROACH: Pose = { x: 2.625, z: 2.625, facingDeg: 90 };
const PEEK_RIGHT_SPOT: Pose = { x: 3.125, z: 0.375, facingDeg: 0 };
const BODY_HEIGHT_Y = 0.9;

const makeScene = (): Scene => {
  const engine = new NullEngine({
    renderWidth: RENDER_SIZE.width,
    renderHeight: RENDER_SIZE.height,
    textureSize: 512,
    deterministicLockstep: false,
    lockstepMaxSteps: 4,
  });
  const scene = new Scene(engine);
  scene.useConstantAnimationDeltaTime = true;
  onTestFinished(() => {
    scene.dispose();
    engine.dispose();
  });
  return scene;
};

const startBases = async (): Promise<{ readonly good: string; readonly broken: string }> => {
  const origin = await startFixtureServer();
  return { good: `${origin}/assets/`, broken: `${origin}/assets-broken/` };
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

const roomOf = async (scene: Scene, assetBase: string): Promise<{ playNodeClip(nodeId: string, clip: string): void; aspect(): number }> => {
  const result = await loadRoom(scene, DEFAULT_ROOM_LAYOUT, assetBase);
  if (!result.ok) throw new Error(`部屋の読み込みに失敗: ${result.code}`);
  return result.value;
};

const rigOf = async (scene: Scene, assetBase: string): Promise<{ readonly port: CharacterRigPort; readonly meshes: readonly AbstractMesh[] }> => {
  const result = await createCharacterRig(scene, assetBase);
  if (!result.ok) throw new Error(`キャラクターの読み込みに失敗: ${result.code}`);
  return result.value;
};

const animateUntil = (scene: Scene, done: () => boolean): boolean =>
  done() ||
  Array.from({ length: FRAME_LIMIT }).some(() => {
    scene.animate();
    return done();
  });

const activeMeshNames = (scene: Scene): readonly string[] => {
  scene.render();
  return scene
    .getActiveMeshes()
    .data.slice(0, scene.getActiveMeshes().length)
    .map((mesh) => mesh.name);
};

describe("scene-room", () => {
  it("ts-room-load: 部屋の配置のとおりに、机と椅子がワールド座標の位置に置かれ、正面の目印が、机は -X、椅子は +X、部屋は +Z を向く", async () => {
    const bases = await startBases();
    const scene = makeScene();

    const room = await roomOf(scene, bases.good);

    expect([
      absolute(scene, "DeskRoot"),
      absolute(scene, "ChairRoot"),
      front(scene, "DeskRoot"),
      front(scene, "ChairRoot"),
      front(scene, "RoomRoot"),
    ]).toEqual([
      [3.3, 0, 2.65],
      [2.1, 0, 2.625],
      [-1, 0, 0],
      [1, 0, 0],
      [0, 0, 1],
    ]);
    const camera = scene.activeCamera;
    expect(camera === null ? null : [camera.position.asArray(), round(camera.fov), rounded(camera.getForwardRay().direction)]).toEqual([
      [0, 1.2, -4.2],
      0.698,
      [0, 0, 1],
    ]);
    expect(room.aspect()).toBe(RENDER_SIZE.width / RENDER_SIZE.height);
  });

  it("ts-room-missing-root: 配置が指すルートノードが GLB に無いと asset-load-failed", async () => {
    const bases = await startBases();
    const scene = makeScene();
    const wrongRootLayout: RoomLayout = {
      ...DEFAULT_ROOM_LAYOUT,
      nodes: DEFAULT_ROOM_LAYOUT.nodes.map((node) => (node.id === "desk" ? { ...node, rootNode: "NoSuchRoot" } : node)),
    };

    expect(await loadRoom(scene, wrongRootLayout, bases.good)).toEqual({ ok: false, code: "asset-load-failed" });
  });

  it("ts-rig-load: キャラクターを読み込み、1 回再生のクリップは終わると clipFinished が true になる", async () => {
    const bases = await startBases();
    const scene = makeScene();
    const { port } = await rigOf(scene, bases.good);

    port.playOnce("greet");
    const before = port.clipFinished("greet");
    animateUntil(scene, () => port.clipFinished("greet"));
    const after = port.clipFinished("greet");

    expect([before, after]).toEqual([false, true]);
  });

  it("ts-rig-missing-clip: greet のクリップを欠いたキャラクターは asset-load-failed", async () => {
    const bases = await startBases();
    const scene = makeScene();

    expect(await createCharacterRig(scene, bases.broken)).toEqual({ ok: false, code: "asset-load-failed" });
  });

  it("ts-rig-facing: 向き 0 では正面の目印がカメラ側に、向き 90 では画面右に来て、setPose の位置がルートのワールド座標になる", async () => {
    const bases = await startBases();
    const scene = makeScene();
    const { port } = await rigOf(scene, bases.good);

    port.setPose({ ...CHAIR_APPROACH, facingDeg: 0 });
    const front0 = front(scene, "CharacterRoot");
    port.setPose({ ...CHAIR_APPROACH, facingDeg: 90 });
    const front90 = front(scene, "CharacterRoot");

    expect([front0?.[2], front90?.[0], absolute(scene, "CharacterRoot")]).toEqual([-1, 1, [2.625, 0, 2.625]]);
  });

  it("ts-rig-node-clip: 椅子の倒れるクリップを名前で再生できる", async () => {
    const bases = await startBases();
    const scene = makeScene();
    const room = await roomOf(scene, bases.good);

    const before = scene.getAnimationGroupByName("lean_fall")?.isPlaying === true;
    room.playNodeClip("chair", "lean_fall");

    expect([before, scene.getAnimationGroupByName("lean_fall")?.isPlaying]).toEqual([false, true]);
  });

  it("ts-pick: 正面に立つキャラクターは画面の中央で当たり、画面の隅では当たらない", async () => {
    const bases = await startBases();
    const scene = makeScene();
    await roomOf(scene, bases.good);
    const { port, meshes } = await rigOf(scene, bases.good);
    port.setPose(DEFAULT_ROOM_LAYOUT.frontSpot);
    scene.render();

    expect([
      isCharacterHit(scene, SCREEN_CENTER.x, SCREEN_CENTER.y, meshes),
      isCharacterHit(scene, SCREEN_CORNER.x, SCREEN_CORNER.y, meshes),
    ]).toEqual([true, false]);
  });

  it("ts-rig-cull-peek: 画面の端の外へ置いて頭の骨を内側へ動かすと、当たり判定を取る前でも、顔のメッシュが描画の対象に入る", async () => {
    const bases = await startBases();
    const scene = makeScene();
    await roomOf(scene, bases.good);
    const { port, meshes } = await rigOf(scene, bases.good);
    port.setPose(PEEK_RIGHT_SPOT);
    const head = scene.getTransformNodeByName("Head");
    head?.position.set(head.position.x - PEEK_GEOMETRY.headLeanM, head.position.y, head.position.z);

    const activeBeforePick = activeMeshNames(scene);
    isCharacterHit(scene, SCREEN_CENTER.x, SCREEN_CENTER.y, meshes);
    const activeAfterPick = activeMeshNames(scene);

    expect([activeBeforePick.includes("FaceMesh"), activeAfterPick.includes("FaceMesh")]).toEqual([true, true]);
  });

  it("ts-pick-seated: 座った姿勢では、座面の上の体の位置が当たり、椅子の前の立ち位置の空間は当たらない", async () => {
    const bases = await startBases();
    const scene = makeScene();
    await roomOf(scene, bases.good);
    const { port, meshes } = await rigOf(scene, bases.good);
    port.setPose(CHAIR_APPROACH);
    scene.getTransformNodeByName("Hips")?.position.set(0, SIT_GEOMETRY.seatHeightM, -SIT_GEOMETRY.seatBackOffsetM);
    scene.render();
    const viewport = new Viewport(0, 0, RENDER_SIZE.width, RENDER_SIZE.height);
    const hitAt = (world: Vector3): boolean => {
      const screen = Vector3.Project(world, Matrix.Identity(), scene.getTransformMatrix(), viewport);
      return isCharacterHit(scene, screen.x, screen.y, meshes);
    };
    const seatBody = new Vector3(CHAIR_APPROACH.x - SIT_GEOMETRY.seatBackOffsetM, BODY_HEIGHT_Y, CHAIR_APPROACH.z);
    const standSpot = new Vector3(CHAIR_APPROACH.x, BODY_HEIGHT_Y, CHAIR_APPROACH.z);

    expect([hitAt(seatBody), hitAt(standSpot), hitAt(seatBody)]).toEqual([true, false, true]);
  });
});
