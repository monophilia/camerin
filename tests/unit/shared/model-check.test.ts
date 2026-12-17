import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL, MODEL_CATALOG, MODEL_FILES, MODEL_LIMITS, RIG_ASSET } from "../../../src/contract/types";
import type {
  FrontPartJson,
  FrontRigJson,
  HairSpec,
  ModelLayoutJson,
  ModelMetaJson,
  ModelViolation,
  SidePartJson,
  SideRigJson,
  SwaySpec,
} from "../../../src/contract/types";
import { isFrontRigJson, isModelMetaJson, isSideRigJson } from "../../../src/shared/guards/rig";
import { checkManifests, checkModelFolder } from "../../../src/shared/model/check";
import type { ModelFolderPort } from "../../../src/shared/model/check";

const defaultModelDir = join(fileURLToPath(new URL("../../../assets", import.meta.url)), MODEL_CATALOG.builtinDir, DEFAULT_MODEL.id);

const fixtureModelsDir = fileURLToPath(new URL("../../fixtures/models", import.meta.url));

const readModelJson = (file: string) => JSON.parse(readFileSync(join(defaultModelDir, file), "utf8"));

const omitKey = (record: object, key: string) => Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));

describe("モデルの定義ファイルの型ガード", () => {
  const meta: ModelMetaJson = readModelJson(MODEL_FILES.meta);
  const front: FrontRigJson = readModelJson(MODEL_FILES.front);
  const side: SideRigJson = readModelJson(MODEL_FILES.side);

  it("tsh-guard-shapes: 移行した 3 つの定義ファイルは型ガードを通り、schema 2 の rig.json は通らない", () => {
    const oldFront = { ...front, schema: 2 };
    expect([isFrontRigJson(front), isSideRigJson(side), isModelMetaJson(meta), isFrontRigJson(oldFront)]).toEqual([true, true, true, false]);
  });

  it("tsh-guard-shapes: schema 1 の side_rig.json と displayName の無い model.json は型ガードを通らない", () => {
    const oldSide = { ...side, schema: 1 };
    const unnamedMeta = omitKey(meta, "displayName");
    expect([isSideRigJson(oldSide), isModelMetaJson(unnamedMeta)]).toEqual([false, false]);
  });
});

type ModelJson = { readonly meta: ModelMetaJson; readonly front: FrontRigJson; readonly side: SideRigJson };

const loadModel = (dir: string): ModelJson => ({
  meta: JSON.parse(readFileSync(join(dir, MODEL_FILES.meta), "utf8")),
  front: JSON.parse(readFileSync(join(dir, MODEL_FILES.front), "utf8")),
  side: JSON.parse(readFileSync(join(dir, MODEL_FILES.side), "utf8")),
});

const box = { x: 0, y: 0, w: 10, h: 10 };

const frontPart = (id: string, extra: Partial<FrontPartJson> = {}): FrontPartJson => ({
  id,
  anchor: "body",
  zIndex: 0,
  pivot: [0, 0],
  meshCols: 1,
  meshRows: 1,
  bounds: box,
  ...extra,
});

const headPart = (id: string, extra: Partial<FrontPartJson> = {}): FrontPartJson => frontPart(id, { anchor: "head", ...extra });

const sidePart = (id: string, extra: Partial<SidePartJson> = {}): SidePartJson => ({
  id,
  role: "torso",
  zIndex: 0,
  bounds: box,
  pivot: [0, 0],
  meshCols: 1,
  meshRows: 1,
  ...extra,
});

const frontRig = (parts: readonly FrontPartJson[]): FrontRigJson => ({
  schema: 3,
  canvasWidth: 100,
  canvasHeight: 200,
  headPivot: [50, 60],
  eyeLCenter: [40, 70],
  eyeRCenter: [60, 70],
  mouthCenter: [50, 90],
  parts,
});

const sideRig = (parts: readonly SidePartJson[]): SideRigJson => ({
  schema: 2,
  canvasWidth: 300,
  canvasHeight: 400,
  floorY: 380,
  bodyHeight: 350,
  hipsPivot: [150, 200],
  kneePivot: [150, 280],
  shoulderPivot: [150, 120],
  neckPivot: [150, 100],
  headPivot: [150, 80],
  parts,
});

const baseMeta: ModelMetaJson = { schema: 1, displayName: "テスト" };
const baseFront = frontRig([frontPart("body")]);
const baseSide = sideRig([sidePart("torso")]);

const eyeSpec = { side: "R", squash: false, gaze: false, alpha: "open" } as const;
const swaySpec: SwaySpec = { spring: "cloth", pow: 1, gainX: 1, walkGainX: 1, liftSpring: "cloth", liftGain: 1, scale: 1 };
const hairSpec: HairSpec = {
  bendSpring: null,
  tipSpring: "backTip",
  driveLimit: null,
  sideGuard: null,
  bendGain: 0.01,
  bendPow: 1,
  sweepGain: 1,
  sweepPow: 1,
  liftGain: 1,
  liftPow: 1,
};
const bendSpec = { swayGain: 1, velGain: 1, pow: 1 };

const check = (front: FrontRigJson = baseFront, side: SideRigJson = baseSide, meta: ModelMetaJson = baseMeta): readonly ModelViolation[] =>
  checkManifests(meta, front, side);

const checkFront = (...parts: readonly FrontPartJson[]) => check(frontRig(parts));

const checkSide = (...parts: readonly SidePartJson[]) => check(baseFront, sideRig(parts));

const checkLayout = (layout: ModelLayoutJson) => check(baseFront, baseSide, { ...baseMeta, layout });

const kindsOf = (violations: readonly ModelViolation[]) => violations.map((violation) => violation.kind);

const isClean = (violations: readonly ModelViolation[]) => violations.length === 0;

const firstKind = (violations: readonly ModelViolation[]) => violations[0]?.kind;

describe("checkManifests", () => {
  it("tsh-check-ok: 既定モデルと mini-costume は違反が 0 件", () => {
    const violet = loadModel(defaultModelDir);
    const mini = loadModel(join(fixtureModelsDir, "mini-costume"));
    expect([checkManifests(violet.meta, violet.front, violet.side), checkManifests(mini.meta, mini.front, mini.side)]).toEqual([[], []]);
  });

  it("tsh-check-clip: clipBy の連なりと循環は clip-chain、無い id と自分は clip-target-missing", () => {
    const cycle = loadModel(join(fixtureModelsDir, "broken-clip-cycle"));
    const cycleKinds = kindsOf(checkManifests(cycle.meta, cycle.front, cycle.side));
    expect(cycleKinds).toContain("clip-chain");
    expect([...new Set(cycleKinds)]).toEqual(["clip-chain"]);
    const chain = kindsOf(checkFront(frontPart("a", { clipBy: "b" }), frontPart("b", { clipBy: "c" }), frontPart("c")));
    const missing = kindsOf(checkFront(frontPart("a", { clipBy: "nothing" })));
    const itself = kindsOf(checkFront(frontPart("a", { clipBy: "a" })));
    expect([chain, missing, itself]).toEqual([["clip-chain"], ["clip-target-missing"], ["clip-target-missing"]]);
  });

  it("tsh-check-fields: anchor に無い欄・eye と mouth の重なり・hair の重なり・髪でない横向きの bend は field-not-allowed、hand の無い peek-hand は field-missing", () => {
    const hairBoth: HairSpec = { ...hairSpec, driveLimit: 1, sideGuard: { side: "R", kind: "inner" } };
    const kinds = [
      kindsOf(checkFront(frontPart("a", { eye: eyeSpec }))),
      kindsOf(checkFront(headPart("a", { sway: swaySpec }))),
      kindsOf(checkFront(headPart("a", { eye: eyeSpec, mouth: "open" }))),
      kindsOf(checkFront(headPart("a", { hair: hairBoth }))),
      kindsOf(checkSide(sidePart("a", { role: "torso", bend: bendSpec }))),
      kindsOf(checkFront(frontPart("a", { anchor: "peek-hand" }))),
    ].flat();
    expect(kinds).toEqual(["field-not-allowed", "field-not-allowed", "field-not-allowed", "field-not-allowed", "field-not-allowed", "field-missing"]);
  });

  it("tsh-check-fields: 1 つだけの eye・brow が false・どちらか一方の hair の駆動・髪の role の bend・hand のある peek-hand は通る", () => {
    const hairDrive: HairSpec = { ...hairSpec, driveLimit: 1 };
    const results = [
      checkFront(headPart("a", { eye: eyeSpec })),
      checkFront(headPart("a", { eye: eyeSpec, brow: false })),
      checkFront(headPart("a", { hair: hairDrive })),
      checkSide(sidePart("a", { role: "hair_bangs", bend: bendSpec })),
      checkFront(frontPart("a", { anchor: "peek-hand", hand: "R" })),
    ];
    expect(results.map(isClean)).toEqual([true, true, true, true, true]);
    expect(kindsOf(checkFront(headPart("a", { eye: eyeSpec, brow: true })))).toEqual(["field-not-allowed"]);
  });

  it("tsh-check-names: パーツの id と image の名前、同じ定義ファイルの中の id の重なり", () => {
    const withId = (id: string) => checkFront(frontPart(id));
    expect(kindsOf(withId("../x"))).toEqual(["part-name-invalid"]);
    expect([withId("a b"), withId("x".repeat(65)), withId("x".repeat(64))].map(kindsOf)).toEqual([["part-name-invalid"], ["part-name-invalid"], []]);
    const withImage = (image: string) => checkFront(frontPart("a", { image }));
    expect([withImage("../x.png"), withImage("x.jpg"), withImage("x.png")].map(kindsOf)).toEqual([["image-name-invalid"], ["image-name-invalid"], []]);
    const duplicated = [checkFront(frontPart("a"), frontPart("a")), checkSide(sidePart("a"), sidePart("a"))];
    expect(duplicated.map((violations) => violations.map((violation) => [violation.file, violation.kind]))).toEqual([
      [[MODEL_FILES.front, "part-id-duplicated"]],
      [[MODEL_FILES.side, "part-id-duplicated"]],
    ]);
    expect(isClean(check(frontRig([frontPart("shared")]), sideRig([sidePart("shared")])))).toBe(true);
  });

  it("tsh-check-names: 横向きのパーツの id と image の名前は side_rig.json の違反になる", () => {
    const violations = [...checkSide(sidePart("../x")), ...checkSide(sidePart("a", { image: "x.jpg" }))];
    expect(violations.map((violation) => [violation.file, violation.kind])).toEqual([
      [MODEL_FILES.side, "part-name-invalid"],
      [MODEL_FILES.side, "image-name-invalid"],
    ]);
  });

  it("tsh-check-ranges: 数の欄は両端を含む範囲に入る（opacity・hair の pow・横向きの shade と bend）", () => {
    const opacityOf = (opacity: number) => checkFront(frontPart("a", { opacity }));
    expect([isClean(opacityOf(1)), firstKind(opacityOf(1.0001))]).toEqual([true, "param-out-of-range"]);
    const powOf = (bendPow: number) => checkFront(headPart("a", { hair: { ...hairSpec, bendPow } }));
    expect([isClean(powOf(0.25)), firstKind(powOf(0.24))]).toEqual([true, "param-out-of-range"]);
    const shadeOf = (shade: number) => checkSide(sidePart("a", { shade }));
    expect([isClean(shadeOf(2)), firstKind(shadeOf(2.01))]).toEqual([true, "param-out-of-range"]);
    const bendOf = (swayGain: number) => checkSide(sidePart("a", { role: "hair_back", bend: { ...bendSpec, swayGain } }));
    expect([isClean(bendOf(40)), firstKind(bendOf(40.1))]).toEqual([true, "param-out-of-range"]);
  });

  it("tsh-check-ranges: meshCols と meshRows は 1 以上 maxMeshCells 以下の整数", () => {
    const meshOf = (meshCols: number) => kindsOf(checkFront(frontPart("a", { meshCols })));
    expect([64, 65, 0, 1.5].map(meshOf)).toEqual([[], ["mesh-out-of-range"], ["mesh-out-of-range"], ["mesh-out-of-range"]]);
    expect(kindsOf(checkSide(sidePart("a", { meshRows: 65 })))).toEqual(["mesh-out-of-range"]);
  });

  it("tsh-check-ranges: layout の数の範囲と hit の箱の大小（違反は model.json の違反になる）", () => {
    const ratioOf = (waist: number) => checkLayout({ side: { heightRatio: { waist } } });
    expect([isClean(ratioOf(1.5)), firstKind(ratioOf(1.51))]).toEqual([true, "param-out-of-range"]);
    const flatFront = checkLayout({ hit: { front: { minX: 500, maxX: 500 } } });
    const flatPeek = checkLayout({ hit: { peek: { minX: 500, maxX: 500 } } });
    const lowChest = checkLayout({ hit: { front: { maxY: { chest: 106 } } } });
    expect([flatFront, flatPeek, lowChest].map(kindsOf)).toEqual([["param-out-of-range"], ["param-out-of-range"], ["param-out-of-range"]]);
    expect(ratioOf(1.51).map((violation) => violation.file)).toEqual([MODEL_FILES.meta]);
  });

  it("tsh-check-counts: 正面のパーツは 1〜256 個、横向きは 1〜128 個", () => {
    const frontOf = (count: number) => check(frontRig(Array.from({ length: count }, (_, index) => frontPart(`p${index}`))));
    expect([firstKind(frontOf(0)), isClean(frontOf(MODEL_LIMITS.maxFrontParts)), firstKind(frontOf(MODEL_LIMITS.maxFrontParts + 1))]).toEqual([
      "part-count-out-of-range",
      true,
      "part-count-out-of-range",
    ]);
    const sideOf = (count: number) => check(baseFront, sideRig(Array.from({ length: count }, (_, index) => sidePart(`p${index}`))));
    expect([firstKind(sideOf(0)), isClean(sideOf(MODEL_LIMITS.maxSideParts)), firstKind(sideOf(MODEL_LIMITS.maxSideParts + 1))]).toEqual([
      "part-count-out-of-range",
      true,
      "part-count-out-of-range",
    ]);
  });

  it("違反は MODEL_CHECK_RULE の順（数・名前・重なり・欄・範囲・mesh・clipBy・image・layout）に並ぶ", () => {
    const violations = check(
      frontRig([frontPart("../x", { image: "x.jpg", opacity: 2, meshCols: 0, clipBy: "nothing" }), frontPart("../x")]),
      baseSide,
      { ...baseMeta, layout: { side: { heightRatio: { waist: 9 } } } },
    );
    expect([...new Set(kindsOf(violations))]).toEqual([
      "part-name-invalid",
      "part-id-duplicated",
      "param-out-of-range",
      "mesh-out-of-range",
      "clip-target-missing",
      "image-name-invalid",
    ]);
    expect(violations.at(-1)?.kind).toBe("param-out-of-range");
  });
});

const encodeJson = (value: object) => new TextEncoder().encode(JSON.stringify(value));

const paddedJson = (value: object, size: number) => {
  const bytes = new Uint8Array(size).fill(0x20);
  bytes.set(encodeJson(value));
  return bytes;
};

const pngBytes = (width: number, height: number, colorType = 6, bitDepth = 8, size = 33): Uint8Array => {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  view.setUint8(24, bitDepth);
  view.setUint8(25, colorType);
  return bytes;
};

const jpegBytes = (width: number, height: number, size = 32): Uint8Array => {
  const bytes = new Uint8Array(size);
  bytes.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff]);
  return bytes;
};

const endlessSegmentJpegBytes = (size: number): Uint8Array => {
  const segment = [0xff, 0xe0, 0x00, 0x02];
  const bytes = new Uint8Array(size);
  bytes.set([0xff, 0xd8]);
  bytes.set(
    Array.from({ length: Math.floor((size - 2) / segment.length) }, () => segment).flat(),
    2,
  );
  return bytes;
};

type FakeFiles = ReadonlyMap<string, Uint8Array>;

const validFiles = (): FakeFiles =>
  new Map([
    [MODEL_FILES.meta, encodeJson(baseMeta)],
    [MODEL_FILES.front, encodeJson(baseFront)],
    [MODEL_FILES.side, encodeJson(baseSide)],
    [`${MODEL_FILES.partsDir}body.png`, pngBytes(8, 8)],
    [`${MODEL_FILES.sidePartsDir}torso.png`, pngBytes(8, 8)],
  ]);

const filesWith = (base: FakeFiles, put: readonly (readonly [string, Uint8Array])[], omit: readonly string[] = []): FakeFiles =>
  new Map([...base, ...put].filter(([path]) => !omit.includes(path)));

type FakePortOptions = {
  readonly insideRoot?: boolean;
  readonly enforceLimit?: boolean;
  readonly reportedSizes?: ReadonlyMap<string, number>;
};

const createPort = (files: FakeFiles, options: FakePortOptions = {}) => {
  const reads: string[] = [];
  const port: ModelFolderPort & { readonly reads: readonly string[]; readonly readCount: number } = {
    reads,
    get readCount() {
      return reads.length;
    },
    insideRoot: async () => options.insideRoot ?? true,
    read: async (path, maxBytes) => {
      reads.push(path);
      const reportedSize = options.reportedSizes?.get(path);
      if (reportedSize !== undefined) return { kind: "too-large", size: reportedSize };
      const bytes = files.get(path);
      if (bytes === undefined) return { kind: "missing" };
      return bytes.byteLength > maxBytes && options.enforceLimit !== false ? { kind: "too-large", size: bytes.byteLength } : { kind: "ok", bytes };
    },
  };
  return port;
};

const checkFiles = async (files: FakeFiles, name = "m") => {
  const port = createPort(files);
  const result = await checkModelFolder(name, port);
  return { result, port };
};

const frontPartsNamed = (names: readonly string[]) => frontRig(names.map((name) => frontPart(name)));

const imagePath = (name: string) => `${MODEL_FILES.partsDir}${name}.png`;

describe("checkModelFolder の定義ファイル", () => {
  it("tsh-folder-files: side_rig.json が無ければ file-missing で、画像を読まない", async () => {
    const { result, port } = await checkFiles(filesWith(validFiles(), [], [MODEL_FILES.side]));
    expect([kindsOf(result.violations), port.readCount]).toEqual([["file-missing"], 3]);
    expect(result.violations.map((violation) => violation.file)).toEqual([MODEL_FILES.side]);
    expect(result.meta).toEqual(baseMeta);
  });

  it("tsh-folder-files: rig.json が manifestMaxBytes を 1 バイト超えると file-too-large、ちょうどなら読む", async () => {
    const exact = await checkFiles(filesWith(validFiles(), [[MODEL_FILES.front, paddedJson(baseFront, MODEL_LIMITS.manifestMaxBytes)]]));
    const over = await checkFiles(filesWith(validFiles(), [[MODEL_FILES.front, paddedJson(baseFront, MODEL_LIMITS.manifestMaxBytes + 1)]]));
    expect([kindsOf(exact.result.violations), kindsOf(over.result.violations)]).toEqual([[], ["file-too-large"]]);
    expect(over.port.reads.filter((path) => path.endsWith(".png"))).toEqual([]);
  });

  it("tsh-folder-files: model.json は metaMaxBytes を超えると file-too-large", async () => {
    const exact = await checkFiles(filesWith(validFiles(), [[MODEL_FILES.meta, paddedJson(baseMeta, MODEL_LIMITS.metaMaxBytes)]]));
    const over = await checkFiles(filesWith(validFiles(), [[MODEL_FILES.meta, paddedJson(baseMeta, MODEL_LIMITS.metaMaxBytes + 1)]]));
    expect([kindsOf(exact.result.violations), kindsOf(over.result.violations)]).toEqual([[], ["file-too-large"]]);
  });

  it("tsh-folder-files: port が上限を超えた中身を返しても file-too-large にする", async () => {
    const port = createPort(filesWith(validFiles(), [[MODEL_FILES.front, paddedJson(baseFront, MODEL_LIMITS.manifestMaxBytes + 1)]]), { enforceLimit: false });
    const result = await checkModelFolder("m", port);
    expect(kindsOf(result.violations)).toEqual(["file-too-large"]);
  });

  it("tsh-folder-files: JSON でない・UTF-8 でない・schema が違う定義ファイルは manifest-invalid で、画像を読まない", async () => {
    const notJson = new TextEncoder().encode("{");
    const notUtf8 = new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]);
    const oldSchema = encodeJson({ ...baseFront, schema: 2 });
    const cases = await Promise.all(
      [notJson, notUtf8, oldSchema].map((bytes) => checkFiles(filesWith(validFiles(), [[MODEL_FILES.front, bytes]]))),
    );
    expect(cases.map(({ result }) => kindsOf(result.violations))).toEqual([["manifest-invalid"], ["manifest-invalid"], ["manifest-invalid"]]);
    expect(cases.map(({ port }) => port.readCount)).toEqual([3, 3, 3]);
  });

  it("tsh-folder-files: フォルダの名前が .. や a b なら model-name-invalid、insideRoot が false なら path-outside-root で、ファイルを読まない", async () => {
    const dotDot = await checkFiles(validFiles(), "..");
    const space = await checkFiles(validFiles(), "a b");
    const outside = createPort(validFiles(), { insideRoot: false });
    const outsideResult = await checkModelFolder("m", outside);
    expect([kindsOf(dotDot.result.violations), kindsOf(space.result.violations), kindsOf(outsideResult.violations)]).toEqual([
      ["model-name-invalid"],
      ["model-name-invalid"],
      ["path-outside-root"],
    ]);
    expect([dotDot.port.readCount, space.port.readCount, outside.readCount]).toEqual([0, 0, 0]);
    expect([dotDot.result.meta, outsideResult.meta, outsideResult.hasBackground]).toEqual([null, null, false]);
  });

  it("tsh-check-meta: displayName は 1〜40 文字", async () => {
    const withName = async (displayName: string) => {
      const { result } = await checkFiles(filesWith(validFiles(), [[MODEL_FILES.meta, encodeJson({ ...baseMeta, displayName })]]));
      return result.violations;
    };
    expect([isClean(await withName("あ".repeat(40))), firstKind(await withName("あ".repeat(41))), firstKind(await withName(""))]).toEqual([
      true,
      "manifest-invalid",
      "manifest-invalid",
    ]);
  });
});

describe("checkModelFolder の画像", () => {
  it("tsh-folder-images: 8 ビット RGB（カラータイプ 2）の PNG は image-not-png-rgba で、file はフォルダからの相対パス", async () => {
    const { result } = await checkFiles(filesWith(validFiles(), [[imagePath("body"), pngBytes(8, 8, 2)]]));
    expect(kindsOf(result.violations)).toEqual(["image-not-png-rgba"]);
    expect(result.violations.map((violation) => violation.file)).toEqual([imagePath("body")]);
  });

  it("tsh-folder-images: 16 ビットの PNG・JPEG・画像でない中身も image-not-png-rgba", async () => {
    const results = await Promise.all(
      [pngBytes(8, 8, 6, 16), jpegBytes(8, 8), new Uint8Array(40)].map((bytes) => checkFiles(filesWith(validFiles(), [[imagePath("body"), bytes]]))),
    );
    expect(results.map(({ result }) => kindsOf(result.violations))).toEqual([["image-not-png-rgba"], ["image-not-png-rgba"], ["image-not-png-rgba"]]);
  });

  it("tsh-folder-images: 幅か高さが 2048 を超えると image-too-large、2048 は通る", async () => {
    const sized = async (width: number, height: number) => {
      const { result } = await checkFiles(filesWith(validFiles(), [[imagePath("body"), pngBytes(width, height)]]));
      return kindsOf(result.violations);
    };
    const limit = RIG_ASSET.maxTextureSizePx;
    expect([await sized(limit, limit), await sized(limit + 1, 8), await sized(8, limit + 1)]).toEqual([[], ["image-too-large"], ["image-too-large"]]);
  });

  it("tsh-folder-images: 画像が無ければ file-missing、maxPartFileBytes を 1 バイト超えると file-too-large", async () => {
    const missing = await checkFiles(filesWith(validFiles(), [], [`${MODEL_FILES.sidePartsDir}torso.png`]));
    const exact = await checkFiles(filesWith(validFiles(), [[imagePath("body"), pngBytes(8, 8, 6, 8, RIG_ASSET.maxPartFileBytes)]]));
    const over = await checkFiles(filesWith(validFiles(), [[imagePath("body"), pngBytes(8, 8, 6, 8, RIG_ASSET.maxPartFileBytes + 1)]]));
    expect([missing, exact, over].map(({ result }) => kindsOf(result.violations))).toEqual([["file-missing"], [], ["file-too-large"]]);
    expect(missing.result.violations.map((violation) => violation.file)).toEqual([`${MODEL_FILES.sidePartsDir}torso.png`]);
  });

  it("tsh-folder-images: 大きさの合計が maxTotalImageBytes を超えると images-too-large、ちょうどなら通る", async () => {
    const fullCount = 63;
    const full = pngBytes(1, 1, 6, 8, RIG_ASSET.maxPartFileBytes);
    const names = Array.from({ length: fullCount + 1 }, (_, index) => `p${index}`);
    const sideBytes = pngBytes(8, 8);
    const room = MODEL_LIMITS.maxTotalImageBytes - fullCount * RIG_ASSET.maxPartFileBytes - sideBytes.byteLength;
    const totalOf = async (lastSize: number) => {
      const entries: readonly (readonly [string, Uint8Array])[] = [
        [MODEL_FILES.front, encodeJson(frontPartsNamed(names))],
        ...names.map((name, index): readonly [string, Uint8Array] => [imagePath(name), index < fullCount ? full : pngBytes(1, 1, 6, 8, lastSize)]),
      ];
      const { result } = await checkFiles(filesWith(validFiles(), entries, [imagePath("body")]));
      return kindsOf(result.violations);
    };
    expect([await totalOf(room), await totalOf(room + 1)]).toEqual([[], ["images-too-large"]]);
  });

  it("tsh-folder-images: 画像の数が maxImageFiles を超えても画像を 1 つずつ調べ続け、数の違反が先頭に並ぶ", async () => {
    const names = Array.from({ length: MODEL_LIMITS.maxImageFiles }, (_, index) => `f${index}`);
    const small = pngBytes(8, 8);
    const files = filesWith(validFiles(), [
      [MODEL_FILES.front, encodeJson(frontPartsNamed(names))],
      ...names.map((name): readonly [string, Uint8Array] => [imagePath(name), small]),
    ], [`${MODEL_FILES.sidePartsDir}torso.png`]);
    const { result, port } = await checkFiles(files);
    expect(result.violations.map((violation) => [violation.file, violation.kind])).toEqual([
      [".", "images-too-large"],
      [`${MODEL_FILES.sidePartsDir}torso.png`, "file-missing"],
    ]);
    expect(port.reads.filter((path) => path.endsWith(".png"))).toHaveLength(MODEL_LIMITS.maxImageFiles + 1);
  });

  it("tsh-folder-images: 前の画像の大きさだけで合計を超え、後ろの画像が無い時は、画像ごとの違反の後に合計の images-too-large が並ぶ", async () => {
    const port = createPort(filesWith(validFiles(), [], [`${MODEL_FILES.sidePartsDir}torso.png`]), {
      reportedSizes: new Map([[imagePath("body"), MODEL_LIMITS.maxTotalImageBytes + 1]]),
    });
    const result = await checkModelFolder("m", port);
    expect(result.violations.map((violation) => [violation.file, violation.kind])).toEqual([
      [imagePath("body"), "file-too-large"],
      [`${MODEL_FILES.sidePartsDir}torso.png`, "file-missing"],
      [".", "images-too-large"],
    ]);
  });

  it("tsh-folder-images: 画像の頭を読み切れない細かい区切りだらけの中身は、例外にならず image-not-png-rgba", async () => {
    const { result } = await checkFiles(filesWith(validFiles(), [[imagePath("body"), endlessSegmentJpegBytes(RIG_ASSET.maxPartFileBytes)]]));
    expect(kindsOf(result.violations)).toEqual(["image-not-png-rgba"]);
  });

  it("tsh-folder-images: 同じパスの画像は 1 回だけ読み、(3) に違反が有れば画像を読まない", async () => {
    const shared = frontRig([frontPart("a", { image: "shared.png" }), frontPart("b", { image: "shared.png" })]);
    const sharedRun = await checkFiles(
      filesWith(validFiles(), [[MODEL_FILES.front, encodeJson(shared)], [imagePath("shared"), pngBytes(8, 8)]]),
    );
    expect(sharedRun.port.reads.filter((path) => path === imagePath("shared"))).toHaveLength(1);
    expect(kindsOf(sharedRun.result.violations)).toEqual([]);
    const invalid = await checkFiles(filesWith(validFiles(), [[MODEL_FILES.front, encodeJson(frontPartsNamed(["../x"]))]]));
    expect(kindsOf(invalid.result.violations)).toEqual(["part-name-invalid"]);
    expect(invalid.port.reads.filter((path) => path.endsWith(".png"))).toEqual([]);
  });
});

describe("checkModelFolder の背景", () => {
  const backgroundOf = (bytes: Uint8Array) => filesWith(validFiles(), [[MODEL_FILES.background, bytes]]);
  const limits = RIG_ASSET.background;

  it("tsh-folder-background: room_bg.jpg が無ければ違反なしで hasBackground は false", async () => {
    const absent = await checkFiles(validFiles());
    const tooWide = await checkFiles(backgroundOf(jpegBytes(limits.maxWidthPx + 1, 8)));
    expect([absent.result.hasBackground, kindsOf(tooWide.result.violations)]).toEqual([false, ["background-invalid"]]);
    expect(kindsOf(absent.result.violations)).toEqual([]);
  });

  it("tsh-folder-background: 3840×2160 の JPEG は通り、hasBackground は true", async () => {
    const { result } = await checkFiles(backgroundOf(jpegBytes(limits.maxWidthPx, limits.maxHeightPx)));
    expect([kindsOf(result.violations), result.hasBackground]).toEqual([[], true]);
  });

  it("tsh-folder-background: (3) に違反が有っても背景を調べ、パーツの違反の後に background-invalid が並ぶ", async () => {
    const files = filesWith(validFiles(), [
      [MODEL_FILES.front, encodeJson(frontPartsNamed(["../x"]))],
      [MODEL_FILES.background, jpegBytes(limits.maxWidthPx + 1, 8)],
    ]);
    const { result } = await checkFiles(files);
    expect(kindsOf(result.violations)).toEqual(["part-name-invalid", "background-invalid"]);
  });

  it("tsh-folder-background: 画像の頭を読み切れない細かい区切りだらけの JPEG は、例外にならず background-invalid", async () => {
    const { result } = await checkFiles(backgroundOf(endlessSegmentJpegBytes(limits.maxBytes)));
    expect(kindsOf(result.violations)).toEqual(["background-invalid"]);
  });

  it("tsh-folder-background: 高さ超過・maxBytes + 1 バイト・PNG の中身は background-invalid、ちょうど maxBytes は通る", async () => {
    const cases = await Promise.all(
      [
        jpegBytes(8, limits.maxHeightPx + 1),
        jpegBytes(8, 8, limits.maxBytes + 1),
        pngBytes(8, 8),
        jpegBytes(8, 8, limits.maxBytes),
      ].map((bytes) => checkFiles(backgroundOf(bytes))),
    );
    expect(cases.map(({ result }) => kindsOf(result.violations))).toEqual([["background-invalid"], ["background-invalid"], ["background-invalid"], []]);
    expect(cases[0]?.result.violations.map((violation) => violation.file)).toEqual([MODEL_FILES.background]);
  });
});
