import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL, DEFAULT_MODEL_LAYOUT, MODEL_CATALOG, MODEL_FILES } from "../../../src/contract/types";
import type { FrontPartJson, FrontRigJson, ModelLayoutJson, ModelMetaJson, SidePartJson, SideRigJson } from "../../../src/contract/types";
import { resolveLayout, resolveModel } from "../../../src/shared/model/resolve";

const bounds = { x: 1, y: 2, w: 30, h: 40 };

const meta: ModelMetaJson = { schema: 1, displayName: "テスト" };

const headPart: FrontPartJson = { id: "head", anchor: "head", zIndex: 10, pivot: [5, 6], meshCols: 2, meshRows: 3, bounds };

const torsoPart: SidePartJson = { id: "torso", role: "torso", zIndex: 3, bounds, pivot: [1, 1], meshCols: 2, meshRows: 2 };

const minimalFront: FrontRigJson = {
  schema: 3,
  canvasWidth: 100,
  canvasHeight: 200,
  headPivot: [50, 60],
  eyeLCenter: [40, 70],
  eyeRCenter: [60, 70],
  mouthCenter: [50, 90],
  parts: [
    headPart,
    { id: "body", anchor: "body", zIndex: 5, pivot: [7, 8], meshCols: 4, meshRows: 5, bounds },
    { id: "hand", anchor: "peek-hand", zIndex: 20, pivot: [9, 10], meshCols: 1, meshRows: 1, bounds, hand: "L" },
  ],
};

const minimalSide: SideRigJson = {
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
  parts: [
    torsoPart,
    { id: "back", role: "hair_back", zIndex: 1, bounds, pivot: [2, 2], meshCols: 3, meshRows: 3 },
    { id: "bangs", role: "hair_bangs", zIndex: 9, bounds, pivot: [3, 3], meshCols: 1, meshRows: 2 },
  ],
};

const headDefaults = {
  id: "head",
  image: "head.png",
  anchor: "head",
  zIndex: 10,
  pivot: [5, 6],
  meshCols: 2,
  meshRows: 3,
  bounds,
  visible: true,
  opacity: 1,
  clipBy: null,
  peek: "clip",
  parallax: { x: [0.82, 0.82], y: [0.72, 0.72] },
  eye: null,
  mouth: null,
  brow: false,
  hair: null,
  arm: null,
  chestLift: false,
  sway: null,
  hand: null,
};

const resolvedFrontOf = (part: FrontPartJson) => resolveModel(meta, { ...minimalFront, parts: [part] }, minimalSide).front.parts[0];

const resolvedSideOf = (part: SidePartJson) => resolveModel(meta, minimalFront, { ...minimalSide, parts: [part] }).side.parts[0];

describe("省いた欄を既定で埋めた RigModel", () => {
  it("tsh-resolve-defaults: 正面のパーツは省いた欄が既定で埋まる", () => {
    const model = resolveModel(meta, minimalFront, minimalSide);
    expect(model.front.parts[0]).toStrictEqual(headDefaults);
  });

  it("tsh-resolve-defaults: peek の既定は anchor で決まり、peek-hand は hand を保つ", () => {
    const model = resolveModel(meta, minimalFront, minimalSide);
    const [, body, hand] = model.front.parts;
    expect([body?.peek, hand?.peek, hand?.hand]).toStrictEqual(["hide", "only", "L"]);
  });

  it("tsh-resolve-defaults: 横向きのパーツは、省いた欄が既定で埋まり、bend は髪の role だけ既定を持つ", () => {
    const model = resolveModel(meta, minimalFront, minimalSide);
    expect(model.side.parts).toStrictEqual([
      { id: "torso", image: "torso.png", role: "torso", zIndex: 3, bounds, pivot: [1, 1], meshCols: 2, meshRows: 2, shade: 1, leftOnly: false, visible: true, bend: null },
      {
        id: "back",
        image: "back.png",
        role: "hair_back",
        zIndex: 1,
        bounds,
        pivot: [2, 2],
        meshCols: 3,
        meshRows: 3,
        shade: 1,
        leftOnly: false,
        visible: true,
        bend: { swayGain: 11.5, velGain: 19, pow: 1.45 },
      },
      {
        id: "bangs",
        image: "bangs.png",
        role: "hair_bangs",
        zIndex: 9,
        bounds,
        pivot: [3, 3],
        meshCols: 1,
        meshRows: 2,
        shade: 1,
        leftOnly: false,
        visible: true,
        bend: { swayGain: 5.2, velGain: 7.5, pow: 1.35 },
      },
    ]);
  });

  it("tsh-resolve-defaults: 書いた欄は既定で上書きしない", () => {
    const written = resolvedFrontOf({
      id: "head",
      image: "face.png",
      anchor: "head",
      zIndex: 10,
      pivot: [5, 6],
      meshCols: 2,
      meshRows: 3,
      bounds,
      visible: false,
      opacity: 0.5,
      clipBy: "body",
      peek: "hide",
      parallax: { x: [0.1, 0.2], y: [0.3, 0.4] },
      brow: true,
    });
    const writtenSide = resolvedSideOf({
      id: "back",
      image: "wig.png",
      role: "hair_back",
      zIndex: 1,
      bounds,
      pivot: [2, 2],
      meshCols: 3,
      meshRows: 3,
      shade: 0.8,
      leftOnly: true,
      visible: false,
      bend: { swayGain: 1, velGain: 2, pow: 3 },
    });
    expect([
      [written?.image, written?.visible, written?.opacity, written?.clipBy, written?.peek, written?.parallax, written?.brow],
      [writtenSide?.image, writtenSide?.shade, writtenSide?.leftOnly, writtenSide?.visible, writtenSide?.bend],
    ]).toStrictEqual([
      ["face.png", false, 0.5, "body", "hide", { x: [0.1, 0.2], y: [0.3, 0.4] }, true],
      ["wig.png", 0.8, true, false, { swayGain: 1, velGain: 2, pow: 3 }],
    ]);
  });

  it("tsh-resolve-defaults: 型に無い鍵は結果に入らず、画の寸法と表示名は写る", () => {
    const extra = { note: "読まない" };
    const model = resolveModel(
      { ...meta, ...extra },
      { ...minimalFront, ...extra, parts: [{ ...headPart, ...extra }] },
      { ...minimalSide, ...extra, parts: [{ ...torsoPart, ...extra }] },
    );
    expect(Object.keys(model.front)).toStrictEqual(["canvasWidth", "canvasHeight", "headPivot", "eyeLCenter", "eyeRCenter", "mouthCenter", "parts"]);
    expect(Object.keys(model.front.parts[0] ?? {}).includes("note")).toBe(false);
    expect(Object.keys(model.side.parts[0] ?? {}).includes("note")).toBe(false);
    expect(Object.keys(model.side).includes("note")).toBe(false);
    expect(Object.keys(model.side).includes("schema")).toBe(false);
    expect([model.displayName, model.front.canvasWidth, model.side.floorY, model.side.bodyHeight]).toStrictEqual(["テスト", 100, 380, 350]);
  });

  it("tsh-resolve-defaults: model.json の layout が resolveLayout の結果として layout に入る", () => {
    const layout: ModelLayoutJson = { peek: { clipY: 335 } };
    const model = resolveModel({ ...meta, layout }, minimalFront, minimalSide);
    expect(model.layout).toStrictEqual(resolveLayout(layout));
  });
});

describe("組み込みの既定モデルの解決", () => {
  const modelDir = join(fileURLToPath(new URL("../../../assets", import.meta.url)), MODEL_CATALOG.builtinDir, DEFAULT_MODEL.id);
  const read = (file: string) => JSON.parse(readFileSync(join(modelDir, file), "utf8"));
  const defaultMeta: ModelMetaJson = read(MODEL_FILES.meta);
  const defaultFront: FrontRigJson = read(MODEL_FILES.front);
  const defaultSide: SideRigJson = read(MODEL_FILES.side);

  it("tsh-resolve-defaults: パーツの数と並びは定義ファイルのまま、入力は書き換わらない", () => {
    const before = JSON.stringify([defaultMeta, defaultFront, defaultSide]);
    const model = resolveModel(defaultMeta, defaultFront, defaultSide);
    expect([model.front.parts.map((part) => part.id), model.side.parts.map((part) => part.id)]).toStrictEqual([
      defaultFront.parts.map((part) => part.id),
      defaultSide.parts.map((part) => part.id),
    ]);
    expect(JSON.stringify([defaultMeta, defaultFront, defaultSide])).toBe(before);
  });
});

describe("ModelLayout の解決", () => {
  it("tsh-resolve-layout: peek.clipY だけを書くと clipY はその値で、ほかは既定", () => {
    expect([resolveLayout({ peek: { clipY: 335 } }).peek, resolveLayout(undefined)]).toStrictEqual([{ clipY: 335, headRefSpan: 290 }, DEFAULT_MODEL_LAYOUT]);
  });

  it("tsh-resolve-layout: hit.front.maxY の chest だけを書くと waist は既定", () => {
    const resolved = resolveLayout({ hit: { front: { maxY: { chest: 600 } } } });
    expect(resolved.hit).toStrictEqual({ ...DEFAULT_MODEL_LAYOUT.hit, front: { ...DEFAULT_MODEL_LAYOUT.hit.front, maxY: { waist: 755, chest: 600 } } });
  });

  it("tsh-resolve-layout: 鍵ごとに決まり、全部の区画で書いた数が既定に勝つ", () => {
    const layout: ModelLayoutJson = {
      front: { waist: { bottomY: 700 }, chest: { refWidth: 310, refHeight: 470 } },
      side: { heightRatio: { chest: 0.5 } },
      peek: { headRefSpan: 280 },
      hit: { front: { minX: 1, maxX: 2, minY: 3 }, peek: { minX: 4, maxY: 5 }, sideHalfWidthRatio: 0.4 },
    };
    expect(resolveLayout(layout)).toStrictEqual({
      front: {
        waist: { bottomY: 700, refWidth: 580, refHeight: 655 },
        chest: { bottomY: 568, refWidth: 310, refHeight: 470 },
      },
      side: { heightRatio: { waist: 0.66, chest: 0.5 } },
      peek: { clipY: 331, headRefSpan: 280 },
      hit: {
        front: { minX: 1, maxX: 2, minY: 3, maxY: { waist: 755, chest: 565 } },
        peek: { minX: 4, maxX: 752, minY: 106, maxY: 5 },
        sideHalfWidthRatio: 0.4,
      },
    });
  });

  it("tsh-resolve-layout: 空の layout は全部が既定", () => {
    expect(resolveLayout({})).toStrictEqual(DEFAULT_MODEL_LAYOUT);
  });
});
