import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { DEFAULT_MODEL, DEFAULT_MODEL_LAYOUT, MODEL_FILES, RIG_ASSET, STAGE_STATE } from "../../src/contract/types";
import type {
  FrontPartJson,
  Json,
  ModelRef,
  RigModel,
  RigPose,
  SidePartJson,
  StageHandles,
  StageModelSource,
} from "../../src/contract/types";
import { NO_CLIP_MAX_Y } from "../../src/renderer/rig/gl";
import { bootStage } from "../../src/renderer/rig/stage";
import type { StageDeps } from "../../src/renderer/rig/stage";
import { createFakeCanvas, createFakeGl } from "../helpers/fake-gl";
import type { FakeDraw, FakeGl, LiveResources } from "../helpers/fake-gl";
import { materializeFixtureModel } from "../helpers/model-fixtures";
import { defaultModelDir, loadDefaultModel, loadDefaultModelJson, loadModelFromDir } from "../helpers/rig-assets";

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

type ModelFiles = {
  readonly json: ReadonlyMap<string, Json>;
  hasImage(relative: string): boolean;
};

type HostedModel = { readonly ref: ModelRef; readonly rootUrl: string; readonly files: ModelFiles };

type ModelJsons = { readonly meta: unknown; readonly front: unknown; readonly side: unknown };

type RigOptions = {
  readonly pixelRatio?: number;
  readonly hasContext?: boolean;
  readonly boot?: { readonly ref: ModelRef; readonly files: ModelFiles };
};

const JSON_FILES = [MODEL_FILES.meta, MODEL_FILES.front, MODEL_FILES.side] as const;

const MINI_REF: ModelRef = { source: "user", id: "mini-costume" };
const BROKEN_REF: ModelRef = { source: "user", id: "broken-missing-image" };
const TINY_REF: ModelRef = { source: "user", id: "tiny" };
const SLOW_REF: ModelRef = { source: "user", id: "a" };
const FAST_REF: ModelRef = { source: "user", id: "b" };

const asJson = (value: unknown): Json => JSON.parse(JSON.stringify(value));

const refKey = ({ source, id }: ModelRef): string => `${source}:${id}`;

const rootUrlOf = ({ source, id }: ModelRef): string => `app://room/models/${source}/${encodeURIComponent(id)}/`;

const sourceOf = (ref: ModelRef): StageModelSource => ({ ref, rootUrl: rootUrlOf(ref) });

const filesOfDir = (dir: string): ModelFiles => ({
  json: new Map(JSON_FILES.map((name): [string, Json] => [name, asJson(JSON.parse(readFileSync(join(dir, name), "utf8")))])),
  hasImage: (relative) => existsSync(join(dir, relative)),
});

const filesOfJson = ({ meta, front, side }: ModelJsons): ModelFiles => ({
  json: new Map<string, Json>([
    [MODEL_FILES.meta, asJson(meta)],
    [MODEL_FILES.front, asJson(front)],
    [MODEL_FILES.side, asJson(side)],
  ]),
  hasImage: () => true,
});

const withoutImage = (files: ModelFiles, relative: string): ModelFiles => ({
  ...files,
  hasImage: (path) => path !== relative && files.hasImage(path),
});

const deferred = (): { readonly promise: Promise<void>; readonly open: () => void } => {
  const resolver: { current: () => void } = { current: () => undefined };
  const promise = new Promise<void>((resolve) => {
    resolver.current = resolve;
  });
  return { promise, open: () => resolver.current() };
};

const fixtureRoot = await mkdtemp(join(tmpdir(), "character-room-stage-"));
const miniDir = await materializeFixtureModel("mini-costume", fixtureRoot);
const brokenDir = await materializeFixtureModel("broken-missing-image", fixtureRoot);

afterAll(() => rm(fixtureRoot, { recursive: true, force: true }));

const DEFAULT = loadDefaultModel();
const DEFAULT_JSON = loadDefaultModelJson();
const MINI = loadModelFromDir(miniDir);
const MINI_PART_COUNT = 55;

const liveOf = (model: RigModel): LiveResources => {
  const parts = model.front.parts.length + model.side.parts.length;
  return {
    textures: new Set(model.front.parts.map(({ image }) => image)).size + new Set(model.side.parts.map(({ image }) => image)).size,
    vaos: parts,
    buffers: parts * 3,
    programs: 1,
    shaders: 0,
  };
};

const NOTHING_LIVE: LiveResources = { textures: 0, buffers: 0, vaos: 0, programs: 0, shaders: 0 };

const urlsOf = (ref: ModelRef, model: RigModel): ReadonlySet<string> =>
  new Set([
    ...model.front.parts.map(({ image }) => `${rootUrlOf(ref)}${MODEL_FILES.partsDir}${image}`),
    ...model.side.parts.map(({ image }) => `${rootUrlOf(ref)}${MODEL_FILES.sidePartsDir}${image}`),
  ]);

const partNamed = <T extends { readonly id: string }>(parts: readonly T[], id: string): T => {
  const part = parts.find((candidate) => candidate.id === id);
  if (part === undefined) throw new Error(`既定のモデルに無いパーツ: ${id}`);
  return part;
};

const withFrontPart = (id: string, change: Record<string, unknown>): ModelJsons => ({
  ...DEFAULT_JSON,
  front: { ...DEFAULT_JSON.front, parts: DEFAULT_JSON.front.parts.map((part) => (part.id === id ? { ...part, ...change } : part)) },
});

const withSidePart = (id: string, change: Record<string, unknown>): ModelJsons => ({
  ...DEFAULT_JSON,
  side: { ...DEFAULT_JSON.side, parts: DEFAULT_JSON.side.parts.map((part) => (part.id === id ? { ...part, ...change } : part)) },
});

const tinyModel = (frontParts: readonly FrontPartJson[], sideParts: readonly SidePartJson[]): ModelJsons => ({
  meta: DEFAULT_JSON.meta,
  front: { ...DEFAULT_JSON.front, parts: frontParts },
  side: { ...DEFAULT_JSON.side, parts: sideParts },
});

const FRONT_TORSO: FrontPartJson = { ...partNamed(DEFAULT_JSON.front.parts, "jacket_torso"), id: "torso", image: "jacket_torso.png" };
const SIDE_TORSO: SidePartJson = {
  ...partNamed(DEFAULT_JSON.side.parts, "side_torso"),
  id: "torso",
  image: "side_torso.png",
  meshCols: FRONT_TORSO.meshCols,
  meshRows: FRONT_TORSO.meshRows,
};
const FRONT_TORSO_URL = `${rootUrlOf(TINY_REF)}${MODEL_FILES.partsDir}jacket_torso.png`;
const SIDE_TORSO_URL = `${rootUrlOf(TINY_REF)}${MODEL_FILES.sidePartsDir}side_torso.png`;

const manifestViolations = [
  { name: "clipBy が rig.json の parts に無い id を指す", model: withFrontPart("eye_R_iris", { clipBy: "no_such_part" }) },
  { name: "rig.json の meshCols が 0", model: withFrontPart("nose", { meshCols: 0 }) },
  { name: "rig.json の meshRows が小数", model: withFrontPart("nose", { meshRows: 2.5 }) },
  { name: "side_rig.json の meshRows が上限を超える", model: withSidePart("side_torso", { meshRows: RIG_ASSET.maxMeshCells + 1 }) },
];

const fakeImage = (): TexImageSource => ({ width: 8, height: 8 }) as unknown as TexImageSource;

const createRig = (options: RigOptions = {}) => {
  const canvas = createFakeCanvas(CSS_SIZE);
  const fake = createFakeGl();
  const imagePaths = new Map<TexImageSource, string>();
  const models = new Map<string, HostedModel>();
  const gates = new Map<string, Promise<void>>();
  const pending = new Map<number, (nowMs: number) => void>();
  const pageVisible = { current: true };
  const nextHandle = { current: 1 };
  const clock = { current: 0 };
  const pose = { current: FRONT_POSE };
  const pixelRatio = { current: options.pixelRatio ?? 1 };
  const resizeListeners: (() => void)[] = [];

  const host = (ref: ModelRef, files: ModelFiles): void => {
    models.set(rootUrlOf(ref), { ref, rootUrl: rootUrlOf(ref), files });
  };
  const hold = (ref: ModelRef): (() => void) => {
    const gate = deferred();
    gates.set(rootUrlOf(ref), gate.promise);
    return gate.open;
  };
  const locate = (url: string) => {
    const hosted = [...models.values()].find(({ rootUrl }) => url.startsWith(rootUrl));
    return hosted === undefined ? null : { hosted, relative: url.slice(hosted.rootUrl.length) };
  };

  const boot = options.boot ?? { ref: DEFAULT_MODEL, files: filesOfDir(defaultModelDir()) };
  host(boot.ref, boot.files);

  const deps: StageDeps = {
    canvas,
    getContext: () => (options.hasContext === false ? null : fake.gl),
    assets: {
      loadJson: async (url) => {
        const found = locate(url);
        const json = found === null ? undefined : found.hosted.files.json.get(found.relative);
        if (json === undefined) throw new Error(`読めない JSON: ${url}`);
        return json;
      },
      loadImage: async (url) => {
        const found = locate(url);
        if (found === null) return null;
        await gates.get(found.hosted.rootUrl);
        if (!found.hosted.files.hasImage(found.relative)) return null;
        const image = fakeImage();
        imagePaths.set(image, url);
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
  return { canvas, fake, imagePaths, models, pose, pageVisible, deps, tick, resizeTo, host, hold, bootSource: sourceOf(boot.ref) };
};

const start = async (options: RigOptions = {}) => {
  const rig = createRig(options);
  const result = await bootStage(rig.deps, rig.bootSource);
  if (result.ok) result.value.run(() => ({ load: "active", pose: rig.pose.current }));
  return { ...rig, result };
};

type Started = Awaited<ReturnType<typeof start>>;

const stageOf = ({ result }: Started): StageHandles => {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`起動に失敗: ${result.code}`);
  return result.value;
};

const urlOfDraw = (rig: Started, draw: FakeDraw): string | null => {
  const source = draw.texture;
  return source === null ? null : (rig.imagePaths.get(source) ?? null);
};

const partIdOf = (rig: Started, draw: FakeDraw | undefined): string | null => {
  const url = draw === undefined ? null : urlOfDraw(rig, draw);
  return url === null ? null : basename(url, ".png");
};

const bodyDraws = (rig: Started, from = 0): readonly FakeDraw[] => rig.fake.draws.slice(from).filter((draw) => draw.colorWrite);

const bodyPartIds = (rig: Started): readonly (string | null)[] => bodyDraws(rig).map((draw) => partIdOf(rig, draw));

const drawnUrls = (rig: Started, from = 0): readonly string[] =>
  bodyDraws(rig, from).flatMap((draw) => {
    const url = urlOfDraw(rig, draw);
    return url === null ? [] : [url];
  });

const modelOfUrl = (rig: Started, url: string): string => {
  const hosted = [...rig.models.values()].find(({ rootUrl }) => url.startsWith(rootUrl));
  return hosted === undefined ? "unknown" : refKey(hosted.ref);
};

const drawnModel = (rig: Started, from = 0): string =>
  [...new Set(drawnUrls(rig, from).map((url) => modelOfUrl(rig, url)))].sort().join(",");

const distinct = (values: readonly string[]): readonly string[] => [...new Set(values)].sort();

const clipYOf = (draw: FakeDraw | undefined): number | null => {
  const clipY = draw?.uniforms.u_rigClipMaxY?.[0];
  return clipY === undefined || clipY === NO_CLIP_MAX_Y ? null : clipY;
};

const isAscending = (values: readonly number[]): boolean =>
  values.every((value, index) => index === 0 || value >= (values[index - 1] ?? Number.NEGATIVE_INFINITY));

const gpuFailures = [
  { name: "createTexture が 5 回目に null を返す", inject: (fake: FakeGl) => fake.failTextureAt(5) },
  { name: "createBuffer が 7 回目に null を返す", inject: (fake: FakeGl) => fake.failBufferAt(7) },
  { name: "フラグメントシェーダのコンパイルが失敗する", inject: (fake: FakeGl) => fake.failShaderCompile("fragment") },
  { name: "頂点シェーダのコンパイルが失敗する", inject: (fake: FakeGl) => fake.failShaderCompile("vertex") },
  { name: "プログラムのリンクが失敗する", inject: (fake: FakeGl) => fake.failProgramLink() },
];

const peekClipCases = [
  { name: "既定のモデル", load: null, clipY: DEFAULT_MODEL_LAYOUT.peek.clipY },
  { name: "mini-costume", load: MINI_REF, clipY: 335 },
];

describe("stage-boot", () => {
  it("ti-stage-boot: 起動すると、描画先に ready の目印と描くモデルの目印が付き、最初の 1 枚を描く", async () => {
    const rig = await start();
    const stateBeforeFirstDraw = rig.canvas.getAttribute(STAGE_STATE.attribute);

    rig.tick();

    expect({
      ok: rig.result.ok,
      before: stateBeforeFirstDraw,
      state: rig.canvas.getAttribute(STAGE_STATE.attribute),
      model: rig.canvas.getAttribute(STAGE_STATE.modelAttribute),
      drawCalls: rig.fake.drawCalls > 0,
    }).toEqual({
      ok: true,
      before: null,
      state: STAGE_STATE.ready,
      model: "builtin:violet-gothic",
      drawCalls: true,
    });
  });

  it("ti-stage-no-webgl: WebGL2 のコンテキストが取れないと render-backend-unsupported", async () => {
    const rig = createRig({ hasContext: false });

    const result = await bootStage(rig.deps, rig.bootSource);

    expect(result).toEqual({ ok: false, code: "render-backend-unsupported" });
  });

  it("ti-stage-asset-missing: パーツの画像が 1 枚読めない、または rig.json が型ガードを通らないと asset-load-failed", async () => {
    const files = filesOfDir(defaultModelDir());
    const healthy = await bootStage(createRig().deps, sourceOf(DEFAULT_MODEL));

    const missingImage = createRig({ boot: { ref: DEFAULT_MODEL, files: withoutImage(files, `${MODEL_FILES.partsDir}nose.png`) } });
    const brokenManifest = createRig({ boot: { ref: DEFAULT_MODEL, files: filesOfJson({ ...DEFAULT_JSON, front: { schema: 1 } }) } });

    expect(healthy.ok).toBe(true);
    expect([await bootStage(missingImage.deps, missingImage.bootSource), await bootStage(brokenManifest.deps, brokenManifest.bootSource)]).toEqual([
      { ok: false, code: "asset-load-failed" },
      { ok: false, code: "asset-load-failed" },
    ]);
  });

  it.each(manifestViolations)(
    "ti-stage-asset-missing: MODEL_CHECK_RULE の違反（$name）は、型ガードを通っても asset-load-failed",
    async ({ model }) => {
      const rig = createRig({ boot: { ref: DEFAULT_MODEL, files: filesOfJson(model) } });

      const result = await bootStage(rig.deps, rig.bootSource);

      expect(result).toEqual({ ok: false, code: "asset-load-failed" });
    },
  );

  it("ti-stage-draw-order: 正面は zIndex の順に描き、同じ zIndex は rig.json の順（nose が hair_crown_cap より先）", async () => {
    const rig = await start();
    rig.tick();
    const zIndexOf = new Map(DEFAULT.front.parts.map((part) => [basename(part.image, ".png"), part.zIndex]));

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

    const bodyIndex = rig.fake.draws.findIndex((draw) => draw.colorWrite && partIdOf(rig, draw) === "eye_R_iris");
    const mask = rig.fake.draws[bodyIndex - 1];
    const body = rig.fake.draws[bodyIndex];

    expect({
      stencilFuncs: [mask?.stencilFunc, body?.stencilFunc],
      maskedBy: partIdOf(rig, mask),
      maskWritesColor: mask?.colorWrite,
    }).toEqual({ stencilFuncs: ["ALWAYS", "EQUAL"], maskedBy: "eye_R_sclera", maskWritesColor: false });
  });

  it("ti-stage-peek-parts: 覗き込みの姿勢では、掴み手 2 つを描き、体のパーツを描かない", async () => {
    const rig = await start();
    rig.pose.current = PEEK_POSE;
    rig.tick();

    const drawn = bodyPartIds(rig);

    expect({
      hands: drawn.filter((id) => id?.startsWith("peek_hand_")).length,
      torsoDrawn: drawn.includes("jacket_torso"),
    }).toEqual({ hands: 2, torsoDrawn: false });
  });

  it.each(peekClipCases)(
    "ti-stage-peek-clip: 覗き込みの描画で、peek が clip のパーツの切り取りの y は描いているモデルの layout.peek.clipY（$name）で、掴み手は切り取らず、体のパーツは描かない",
    async ({ load, clipY }) => {
      const rig = await start();
      const stage = stageOf(rig);
      rig.host(MINI_REF, filesOfDir(miniDir));
      const loaded = load === null ? { ok: true, value: true } : await stage.loadModel(sourceOf(load));
      rig.pose.current = PEEK_POSE;
      const drawsBefore = rig.fake.drawCalls;

      rig.tick();
      const draws = bodyDraws(rig, drawsBefore);
      const drawOf = (id: string): FakeDraw | undefined => draws.find((draw) => partIdOf(rig, draw) === id);

      expect(loaded).toEqual({ ok: true, value: true });
      expect([clipYOf(drawOf("face_base")), clipYOf(drawOf("peek_hand_R")), drawOf("jacket_torso") !== undefined, drawOf("peek_hand_R") !== undefined]).toEqual([
        clipY,
        null,
        false,
        true,
      ]);
    },
  );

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

  it("ki-visible-ignored: visible が false のパーツは、正面でも横向きでも描かない", async () => {
    const shownSide: SidePartJson = { ...SIDE_TORSO, id: "side_torso" };
    const hiddenFront: FrontPartJson = { ...FRONT_TORSO, id: "hidden_front", image: "hidden_front.png", visible: false };
    const hiddenSide: SidePartJson = { ...SIDE_TORSO, id: "hidden_side", image: "hidden_side.png", visible: false };
    const files = filesOfJson(tinyModel([FRONT_TORSO, hiddenFront], [shownSide, hiddenSide]));
    const rig = await start({ boot: { ref: TINY_REF, files } });
    stageOf(rig);

    rig.tick();
    const frontDrawn = drawnUrls(rig);
    const sideStart = rig.fake.drawCalls;
    rig.pose.current = SIDE_RIGHT_POSE;
    rig.tick();

    expect([frontDrawn, drawnUrls(rig, sideStart)]).toEqual([[FRONT_TORSO_URL], [SIDE_TORSO_URL]]);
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
      live: rig.fake.live(),
    }).toEqual({ drawn: true, programs: [2], reusedTexture: false, live: liveOf(DEFAULT) });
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

  it("ti-stage-load-model: loadModel でモデルを差し替えると、次の描画から新しいモデルで描き、前のモデルの GPU の資源をすべて消す", async () => {
    const rig = await start();
    const stage = stageOf(rig);
    rig.tick();
    rig.host(MINI_REF, filesOfDir(miniDir));

    const result = await stage.loadModel(sourceOf(MINI_REF));
    const drawsBefore = rig.fake.drawCalls;
    rig.tick();
    rig.pose.current = SIDE_RIGHT_POSE;
    rig.tick();
    const drawn = drawnUrls(rig, drawsBefore);
    const miniUrls = urlsOf(MINI_REF, MINI);

    expect({
      result,
      model: rig.canvas.getAttribute(STAGE_STATE.modelAttribute),
      drawnFromMini: drawn.length > 0 && drawn.every((url) => miniUrls.has(url)),
    }).toEqual({ result: { ok: true, value: true }, model: "user:mini-costume", drawnFromMini: true });
    expect(rig.fake.live()).toEqual({
      textures: miniUrls.size,
      vaos: MINI_PART_COUNT,
      buffers: MINI_PART_COUNT * 3,
      programs: 1,
      shaders: 0,
    });
  });

  it("ti-stage-load-failure: 画像が 1 枚読めないモデルの loadModel は asset-load-failed で、描くモデルも GPU の資源も変えない", async () => {
    const rig = await start();
    const stage = stageOf(rig);
    rig.tick();
    const partsBefore = distinct(drawnUrls(rig));
    rig.host(BROKEN_REF, filesOfDir(brokenDir));
    const before = rig.fake.live();

    const result = await stage.loadModel(sourceOf(BROKEN_REF));
    const drawsBefore = rig.fake.drawCalls;
    rig.tick();

    expect([result, rig.fake.live()]).toEqual([{ ok: false, code: "asset-load-failed" }, before]);
    expect({ model: rig.canvas.getAttribute(STAGE_STATE.modelAttribute), parts: distinct(drawnUrls(rig, drawsBefore)) }).toEqual({
      model: "builtin:violet-gothic",
      parts: partsBefore,
    });
  });

  it.each(gpuFailures)(
    "ti-stage-gpu-failure: GPU の資源を作る途中で失敗する（$name）と、loadModel は render-backend-unsupported で、その読み込みで作った資源をすべて消し、描くモデルを変えない",
    async ({ inject }) => {
      const rig = await start();
      const stage = stageOf(rig);
      rig.tick();
      rig.host(MINI_REF, filesOfDir(miniDir));
      const before = rig.fake.live();
      inject(rig.fake);

      const result = await stage.loadModel(sourceOf(MINI_REF));
      const drawsBefore = rig.fake.drawCalls;
      rig.tick();

      expect([result, rig.fake.live()]).toEqual([{ ok: false, code: "render-backend-unsupported" }, before]);
      expect({ model: rig.canvas.getAttribute(STAGE_STATE.modelAttribute), drawn: drawnModel(rig, drawsBefore) }).toEqual({
        model: "builtin:violet-gothic",
        drawn: "builtin:violet-gothic",
      });
    },
  );

  it.each(gpuFailures)(
    "ti-stage-gpu-failure: 起動の時に GPU の資源を作る途中で失敗する（$name）と、bootStage は render-backend-unsupported で、作った資源をすべて消す",
    async ({ inject }) => {
      const rig = createRig();
      inject(rig.fake);

      const result = await bootStage(rig.deps, rig.bootSource);

      expect([result, rig.fake.live(), rig.canvas.getAttribute(STAGE_STATE.modelAttribute)]).toEqual([
        { ok: false, code: "render-backend-unsupported" },
        NOTHING_LIVE,
        null,
      ]);
    },
  );

  it("ti-stage-superseded: 読んでいる途中に次の loadModel が来て、後が先に終わると、先の分は asset-load-failed で描かず、GPU の資源も残さない", async () => {
    const rig = await start();
    const stage = stageOf(rig);
    rig.tick();
    rig.host(SLOW_REF, filesOfDir(miniDir));
    rig.host(FAST_REF, filesOfDir(defaultModelDir()));
    const openSlow = rig.hold(SLOW_REF);

    const first = stage.loadModel(sourceOf(SLOW_REF));
    const second = await stage.loadModel(sourceOf(FAST_REF));
    openSlow();
    const firstResult = await first;
    const drawsBefore = rig.fake.drawCalls;
    rig.tick();

    expect(second).toEqual({ ok: true, value: true });
    expect([firstResult, drawnModel(rig, drawsBefore), rig.fake.live().programs]).toEqual([
      { ok: false, code: "asset-load-failed" },
      "user:b",
      1,
    ]);
    expect([rig.canvas.getAttribute(STAGE_STATE.modelAttribute), rig.fake.live()]).toEqual(["user:b", liveOf(DEFAULT)]);
  });

  it("ti-stage-context-lost: コンテキストを失っている間の loadModel は GPU の資源を作らずに差し替え、戻った後に新しいモデルの資源を作って描く", async () => {
    const rig = await start();
    const stage = stageOf(rig);
    rig.tick();
    rig.host(MINI_REF, filesOfDir(miniDir));
    rig.canvas.dispatch("webglcontextlost");
    const createdBefore = rig.fake.resourcesCreated;

    const result = await stage.loadModel(sourceOf(MINI_REF));
    const created = rig.fake.resourcesCreated - createdBefore;
    rig.canvas.dispatch("webglcontextrestored");
    const drawsBefore = rig.fake.drawCalls;
    rig.tick();
    rig.pose.current = SIDE_RIGHT_POSE;
    rig.tick();
    const drawn = drawnUrls(rig, drawsBefore);
    const miniUrls = urlsOf(MINI_REF, MINI);

    expect(result).toEqual({ ok: true, value: true });
    expect(rig.canvas.getAttribute(STAGE_STATE.modelAttribute)).toBe("user:mini-costume");
    expect([created, rig.fake.live().vaos, drawn.length > 0 && drawn.every((url) => miniUrls.has(url))]).toEqual([0, MINI_PART_COUNT, true]);
  });

  it("ti-stage-key-collision: 正面と横向きに同じ id のパーツがあっても、正面は正面の画像、横向きは横向きの画像で描く", async () => {
    const files = filesOfJson(tinyModel([FRONT_TORSO], [SIDE_TORSO]));
    const rig = await start({ boot: { ref: TINY_REF, files } });
    stageOf(rig);

    rig.tick();
    const frontTexture = drawnUrls(rig);
    const sideStart = rig.fake.drawCalls;
    rig.pose.current = SIDE_RIGHT_POSE;
    rig.tick();
    const sideTexture = drawnUrls(rig, sideStart);

    expect([frontTexture, sideTexture]).toEqual([[FRONT_TORSO_URL], [SIDE_TORSO_URL]]);
  });
});
