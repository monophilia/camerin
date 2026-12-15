import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ASSET_PATHS, PEEK_HAND_PARTS, RIG_ASSET, RIG_LAYOUT, STAGE_STATE } from "../../src/contract/types";
import type { Json, RigPose } from "../../src/contract/types";
import { NO_CLIP_MAX_Y } from "../../src/renderer/rig/gl";
import { bootStage } from "../../src/renderer/rig/stage";
import type { StageDeps } from "../../src/renderer/rig/stage";
import { createFakeCanvas, createFakeGl } from "../helpers/fake-gl";
import type { FakeDraw } from "../helpers/fake-gl";
import { loadFrontRig, loadSideRig } from "../helpers/rig-assets";

const assetRoot = fileURLToPath(new URL("../../assets", import.meta.url));
const readAsset = (path: string): Json => JSON.parse(readFileSync(join(assetRoot, path), "utf8"));

const CSS_SIZE = { width: 1280, height: 800 } as const;
const FRAME_STEP_MS = 100;
const SCREEN_CENTER = { x: 640, y: 400 } as const;

const FRONT_POSE: RigPose = {
  state: "front",
  view: "front",
  visible: true,
  anchorXRatio: 0.5,
  offsetYPx: 0,
  scaleMul: 1,
  walkPhase: 0,
  walkAmp: 0,
  bodyLeanDeg: 0,
  headYawBias: 0,
  velX: 0,
  peekEdge: "none",
  peekSlidePx: 0,
  peekTiltRad: 0,
  handsAlpha: 0,
  tapBounce: 0,
};
const PEEK_POSE: RigPose = { ...FRONT_POSE, state: "peek_left", peekEdge: "left", handsAlpha: 1 };
const SIDE_RIGHT_POSE: RigPose = { ...FRONT_POSE, state: "roam_walk", view: "side_right", walkAmp: 1 };
const SIDE_LEFT_POSE: RigPose = { ...SIDE_RIGHT_POSE, view: "side_left" };

type RigOptions = {
  readonly pixelRatio?: number;
  readonly hasContext?: boolean;
  readonly missingImages?: readonly string[];
  readonly loadJson?: (path: string) => Promise<Json>;
};

const fakeImage = (): TexImageSource => ({ width: 8, height: 8 }) as unknown as TexImageSource;

const asJson = (value: unknown): Json => JSON.parse(JSON.stringify(value));

const MESH_LIMIT = RIG_ASSET.maxMeshCells;

const withFrontPart = (id: string, change: Record<string, unknown>) => {
  const front = loadFrontRig();
  return asJson({ ...front, parts: front.parts.map((part) => (part.id === id ? { ...part, ...change } : part)) });
};

const withSidePart = (id: string, change: Record<string, unknown>) => {
  const side = loadSideRig();
  return asJson({ ...side, parts: side.parts.map((part) => (part.id === id ? { ...part, ...change } : part)) });
};

const rigViolations = [
  { name: "clipBy が rig.json の parts に無い id を指す", path: ASSET_PATHS.rig, manifest: withFrontPart("eye_R_iris", { clipBy: "no_such_part" }) },
  { name: "rig.json の meshCols が 0", path: ASSET_PATHS.rig, manifest: withFrontPart("nose", { meshCols: 0 }) },
  { name: "rig.json の meshRows が小数", path: ASSET_PATHS.rig, manifest: withFrontPart("nose", { meshRows: 2.5 }) },
  { name: "side_rig.json の meshRows が上限を超える", path: ASSET_PATHS.sideRig, manifest: withSidePart("side_torso", { meshRows: MESH_LIMIT + 1 }) },
];

const createRig = (options: RigOptions = {}) => {
  const canvas = createFakeCanvas(CSS_SIZE);
  const fake = createFakeGl();
  const imagePaths = new Map<TexImageSource, string>();
  const pending = new Map<number, (nowMs: number) => void>();
  const pageVisible = { current: true };
  const nextHandle = { current: 1 };
  const clock = { current: 0 };
  const pose = { current: FRONT_POSE };
  const pixelRatio = { current: options.pixelRatio ?? 1 };
  const resizeListeners: (() => void)[] = [];
  const deps: StageDeps = {
    canvas,
    getContext: () => (options.hasContext === false ? null : fake.gl),
    assets: {
      loadJson: options.loadJson ?? (async (path) => readAsset(path)),
      loadImage: async (path) => {
        if (options.missingImages?.includes(path)) return null;
        const image = fakeImage();
        imagePaths.set(image, path);
        return image;
      },
    },
    frames: {
      requestFrame: (callback) => {
        const handle = nextHandle.current;
        nextHandle.current += 1;
        pending.set(handle, callback);
        return handle;
      },
      cancelFrame: (handle) => {
        pending.delete(handle);
      },
      pageVisible: () => pageVisible.current,
      onPageVisibility: () => undefined,
    },
    devicePixelRatio: () => pixelRatio.current,
    onResize: (listener) => {
      resizeListeners.push(listener);
    },
  };
  const tick = (): void => {
    const callbacks = [...pending.values()];
    pending.clear();
    for (const callback of callbacks) callback(clock.current);
    clock.current += FRAME_STEP_MS;
  };
  const resizeTo = (width: number, height: number): void => {
    canvas.resizeTo(width, height);
    for (const listener of resizeListeners) listener();
  };
  return { canvas, fake, imagePaths, pose, pageVisible, deps, tick, resizeTo };
};

const start = async (options: RigOptions = {}) => {
  const rig = createRig(options);
  const result = await bootStage(rig.deps);
  if (result.ok) result.value.run(() => ({ load: "active", pose: rig.pose.current }));
  return { ...rig, result };
};

const partIdOf = (imagePaths: ReadonlyMap<TexImageSource, string>, draw: FakeDraw | undefined): string | null => {
  const source = draw?.texture ?? null;
  const path = source === null ? undefined : imagePaths.get(source);
  return path === undefined ? null : basename(path, ".png");
};

const bodyPartIds = (rig: Awaited<ReturnType<typeof start>>): readonly (string | null)[] =>
  rig.fake.draws.filter((draw) => draw.colorWrite).map((draw) => partIdOf(rig.imagePaths, draw));

const clipYOf = (draw: FakeDraw | undefined): number | null => {
  const clipY = draw?.uniforms.u_rigClipMaxY?.[0];
  return clipY === undefined || clipY === NO_CLIP_MAX_Y ? null : clipY;
};

const isAscending = (values: readonly number[]): boolean =>
  values.every((value, index) => index === 0 || value >= (values[index - 1] ?? Number.NEGATIVE_INFINITY));

describe("stage-boot", () => {
  it("ti-stage-boot: 起動すると、描画先に ready の目印が付き、最初の 1 枚を描く", async () => {
    const rig = await start();
    const stateBeforeFirstDraw = rig.canvas.getAttribute(STAGE_STATE.attribute);

    rig.tick();

    expect({ ok: rig.result.ok, before: stateBeforeFirstDraw, state: rig.canvas.getAttribute(STAGE_STATE.attribute), drawCalls: rig.fake.drawCalls > 0 }).toEqual({
      ok: true,
      before: null,
      state: STAGE_STATE.ready,
      drawCalls: true,
    });
  });

  it("ti-stage-no-webgl: WebGL2 のコンテキストが取れないと render-backend-unsupported", async () => {
    const rig = createRig({ hasContext: false });

    const result = await bootStage(rig.deps);

    expect(result).toEqual({ ok: false, code: "render-backend-unsupported" });
  });

  it("ti-stage-asset-missing: パーツの画像が 1 枚読めない、または rig.json が型ガードを通らないと asset-load-failed", async () => {
    const healthy = await bootStage(createRig().deps);

    const missingImage = await bootStage(createRig({ missingImages: [`${ASSET_PATHS.partsDir}nose.png`] }).deps);
    const brokenManifest = await bootStage(
      createRig({ loadJson: async (path) => (path === ASSET_PATHS.rig ? { schema: 1 } : readAsset(path)) }).deps,
    );

    expect(healthy.ok).toBe(true);
    expect([missingImage, brokenManifest]).toEqual([
      { ok: false, code: "asset-load-failed" },
      { ok: false, code: "asset-load-failed" },
    ]);
  });

  it.each(rigViolations)("ti-stage-asset-missing: ASSET_RULE の違反（$name）は、型ガードを通っても asset-load-failed", async ({ path, manifest }) => {
    const result = await bootStage(createRig({ loadJson: async (requested) => (requested === path ? manifest : readAsset(requested)) }).deps);

    expect(result).toEqual({ ok: false, code: "asset-load-failed" });
  });

  it("ti-stage-draw-order: 正面は zIndex の順に描き、同じ zIndex は rig.json の順（nose が hair_crown_cap より先）", async () => {
    const rig = await start();
    rig.tick();
    const zIndexOf = new Map([...loadFrontRig().parts, ...PEEK_HAND_PARTS].map((part) => [part.id, part.zIndex]));

    const drawn = bodyPartIds(rig);
    const drawnZ = drawn.map((id) => zIndexOf.get(id ?? "") ?? Number.NaN);

    expect({ sorted: drawn.length > 0 && isAscending(drawnZ), noseBeforeCap: drawn.indexOf("nose") < drawn.indexOf("hair_crown_cap") }).toEqual({
      sorted: true,
      noseBeforeCap: true,
    });
  });

  it("ti-stage-clip: clipBy を持つパーツは、切り抜き元をステンシルに描いてから、ステンシルが一致する画素だけに描く", async () => {
    const rig = await start();
    rig.tick();

    const bodyIndex = rig.fake.draws.findIndex((draw) => draw.colorWrite && partIdOf(rig.imagePaths, draw) === "eye_R_iris");
    const mask = rig.fake.draws[bodyIndex - 1];
    const body = rig.fake.draws[bodyIndex];

    expect({
      stencilFuncs: [mask?.stencilFunc, body?.stencilFunc],
      maskedBy: partIdOf(rig.imagePaths, mask),
      maskWritesColor: mask?.colorWrite,
    }).toEqual({ stencilFuncs: ["ALWAYS", "EQUAL"], maskedBy: "eye_R_sclera", maskWritesColor: false });
  });

  it("ti-stage-peek-parts: 覗き込みの姿勢では、掴み手 2 つを描き、体のパーツを描かず、掴み手のほかに切り取り線を渡す", async () => {
    const rig = await start();
    rig.pose.current = PEEK_POSE;
    rig.tick();

    const drawn = bodyPartIds(rig);
    const bodyDrawOf = (id: string): FakeDraw | undefined =>
      rig.fake.draws.find((draw) => draw.colorWrite && partIdOf(rig.imagePaths, draw) === id);

    expect({
      hands: drawn.filter((id) => id?.startsWith("peek_hand_")).length,
      torsoDrawn: drawn.includes("jacket_torso"),
      clipYOfFace: clipYOf(bodyDrawOf("face_base")),
      clipYOfHand: clipYOf(bodyDrawOf("peek_hand_R")),
    }).toEqual({ hands: 2, torsoDrawn: false, clipYOfFace: RIG_LAYOUT.peek.clipY, clipYOfHand: null });
  });

  it("ti-stage-side-view: 横向きの姿勢で、目を開けて口を閉じている時、右向きは 13 パーツ、左向きは 15 パーツを描き、左向きは反転して描く", async () => {
    const rig = await start();
    rig.pose.current = SIDE_RIGHT_POSE;
    rig.tick();
    const rightDraws = rig.fake.draws.length;
    rig.pose.current = SIDE_LEFT_POSE;
    rig.tick();
    const leftDraws = rig.fake.draws.slice(rightDraws);

    expect([rightDraws, leftDraws.length, leftDraws.at(-1)?.uniforms.u_flipX?.[0]]).toEqual([13, 15, -1]);
  });

  it("ti-stage-invisible: 見えない姿勢では、消すだけでパーツを描かず、当たり判定は外れる", async () => {
    const rig = await start();
    rig.tick();
    const hitWhileVisible = rig.result.ok && rig.result.value.isCharacterHit(SCREEN_CENTER.x, SCREEN_CENTER.y);
    const drawsBefore = rig.fake.drawCalls;
    const clearsBefore = rig.fake.clears;

    rig.pose.current = { ...FRONT_POSE, visible: false };
    rig.tick();

    expect({
      drawCalls: rig.fake.drawCalls - drawsBefore,
      cleared: rig.fake.clears > clearsBefore,
      hitWhileVisible,
      hit: rig.result.ok && rig.result.value.isCharacterHit(SCREEN_CENTER.x, SCREEN_CENTER.y),
    }).toEqual({ drawCalls: 0, cleared: true, hitWhileVisible: true, hit: false });
  });

  it("ti-stage-ratio: 描画先の解像度は CSS の大きさ × min(画素比, 1.5) で、バッテリー駆動にすると CSS の大きさ × 1.0 になる", async () => {
    const rig = await start({ pixelRatio: 2 });
    rig.tick();
    const normalWidth = rig.canvas.width;

    if (rig.result.ok) rig.result.value.setOnBattery(true);
    rig.tick();
    const batteryWidth = rig.canvas.width;

    expect([normalWidth, batteryWidth]).toEqual([1920, 1280]);
  });

  it("ti-stage-ratio: 見えている間に描画先の大きさが変わると、次の画面の更新を待たずに解像度を合わせて描き直し、見えていない間は描かない", async () => {
    const rig = await start();
    rig.tick();
    const drawsBeforeResize = rig.fake.drawCalls;

    rig.resizeTo(800, 600);
    const whileVisible = { size: [rig.canvas.width, rig.canvas.height], redrawn: rig.fake.drawCalls > drawsBeforeResize };

    rig.pageVisible.current = false;
    const drawsBeforePageHidden = rig.fake.drawCalls;
    rig.resizeTo(640, 480);
    const drawsWhilePageHidden = rig.fake.drawCalls - drawsBeforePageHidden;
    rig.pageVisible.current = true;

    if (rig.result.ok) rig.result.value.setVisible(false);
    const drawsBeforeHidden = rig.fake.drawCalls;
    rig.resizeTo(1024, 512);
    const drawsWhileHidden = rig.fake.drawCalls - drawsBeforeHidden;

    if (rig.result.ok) rig.result.value.setVisible(true);
    rig.tick();

    expect({ whileVisible, drawsWhilePageHidden, drawsWhileHidden, sizeAfterShown: [rig.canvas.width, rig.canvas.height] }).toEqual({
      whileVisible: { size: [800, 600], redrawn: true },
      drawsWhilePageHidden: 0,
      drawsWhileHidden: 0,
      sizeAfterShown: [1024, 512],
    });
  });

  it("ti-stage-context-lost: 戻った後の描画は、作り直したプログラムとテクスチャで行い、失う前の資源を使わない", async () => {
    const rig = await start();
    rig.tick();
    const texturesBeforeLoss = rig.fake.texturesCreated;

    rig.canvas.dispatch("webglcontextlost");
    rig.canvas.dispatch("webglcontextrestored");
    const drawsBeforeRestoredFrame = rig.fake.drawCalls;
    rig.tick();
    const restoredDraws = rig.fake.draws.slice(drawsBeforeRestoredFrame);

    expect({
      drawn: restoredDraws.length > 0,
      programs: [...new Set(restoredDraws.map((draw) => draw.programSerial))],
      reusedTexture: restoredDraws.some((draw) => draw.textureSerial === null || draw.textureSerial <= texturesBeforeLoss),
    }).toEqual({ drawn: true, programs: [2], reusedTexture: false });
  });

  it("ti-stage-context-lost: コンテキストを失うと描画を止め、戻ると資源を作り直して描画を続ける", async () => {
    const rig = await start();
    rig.tick();
    const drawsBeforeLoss = rig.fake.drawCalls;

    const lost = rig.canvas.dispatch("webglcontextlost");
    rig.tick();
    const drawsWhileLost = rig.fake.drawCalls - drawsBeforeLoss;
    rig.canvas.dispatch("webglcontextrestored");
    const programsCreated = rig.fake.programsCreated;
    rig.tick();
    const drawsAfterRestore = rig.fake.drawCalls - drawsBeforeLoss;

    expect(lost.defaultPrevented).toBe(true);
    expect({ drawsWhileLost, programsCreated, drawsAfterRestore: drawsAfterRestore > 0 }).toEqual({
      drawsWhileLost: 0,
      programsCreated: 2,
      drawsAfterRestore: true,
    });
  });
});
