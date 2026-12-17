import {
  FRAMINGS,
  FRONT_ANCHOR_FIELDS,
  MODEL_FILES,
  MODEL_LIMITS,
  MODEL_NAME,
  RIG_ASSET,
  RIG_PARAM_RANGES,
  SIDE_HAIR_ROLES,
} from "../../contract/types";
import type {
  FrontPartJson,
  FrontRigJson,
  HairSpec,
  ModelLayout,
  ModelMetaJson,
  ModelViolation,
  ModelViolationKind,
  PartBounds,
  RigModel,
  SideBendSpec,
  SidePartJson,
  SideRigJson,
  SwaySpec,
  Vec2,
} from "../../contract/types";
import type { Guard } from "../guards/primitives";
import { isFrontRigJson, isModelMetaJson, isSideRigJson } from "../guards/rig";
import { readImageHeader } from "../image-header";
import type { ImageHeader } from "../image-header";
import { resolveLayout, resolveModel } from "./resolve";

export type ModelFileRead =
  | { readonly kind: "missing" }
  | { readonly kind: "too-large"; readonly size: number }
  | { readonly kind: "ok"; readonly bytes: Uint8Array };

export interface ModelFolderPort {
  insideRoot(): Promise<boolean>;
  read(relativePath: string, maxBytes: number): Promise<ModelFileRead>;
}

type ModelFolderCheck = {
  readonly violations: readonly ModelViolation[];
  readonly meta: ModelMetaJson | null;
  readonly hasBackground: boolean;
};

type BackgroundCheck = { readonly present: boolean; readonly violations: readonly ModelViolation[] };

type RangeName = keyof typeof RIG_PARAM_RANGES;

type Slot = { readonly name: string; readonly range: RangeName; readonly value: number };

type CheckedPart = { readonly id: string; readonly image?: string; readonly meshCols: number; readonly meshRows: number };

type PartFile = { readonly file: string; readonly parts: readonly CheckedPart[]; readonly maxParts: number };

type Ordering = { readonly name: string; readonly low: number; readonly high: number };

type ManifestRead<T> = { readonly value: T | null; readonly violations: readonly ModelViolation[] };

type ImageScan = { readonly violations: readonly ModelViolation[]; readonly total: number };

const FOLDER = ".";
const DETAIL_TEXT_CHARS = 64;
const MODEL_NAME_PATTERN = new RegExp(MODEL_NAME.pattern);
const FRONT_FIELDS = Object.values(FRONT_ANCHOR_FIELDS).flat();
const FACE_FIELDS = ["eye", "mouth", "brow"] as const;
const MESH_KEYS = ["meshCols", "meshRows"] as const;

const violation = (file: string, kind: ModelViolationKind, detail: string): ModelViolation => ({ file, kind, detail });

const quote = (text: string): string => JSON.stringify(text.length > DETAIL_TEXT_CHARS ? `${text.slice(0, DETAIL_TEXT_CHARS)}…` : text);

const slot = (name: string, range: RangeName, value: number): Slot => ({ name, range, value });

const pairSlots = (name: string, range: RangeName, pair: Vec2): readonly Slot[] => [
  slot(`${name}[0]`, range, pair[0]),
  slot(`${name}[1]`, range, pair[1]),
];

const boundsSlots = (name: string, bounds: PartBounds): readonly Slot[] => [
  slot(`${name}.bounds.x`, "coordinate", bounds.x),
  slot(`${name}.bounds.y`, "coordinate", bounds.y),
  slot(`${name}.bounds.w`, "extent", bounds.w),
  slot(`${name}.bounds.h`, "extent", bounds.h),
];

const optionalSlots = <T>(value: T | undefined, build: (present: T) => readonly Slot[]): readonly Slot[] =>
  value === undefined ? [] : build(value);

const hairSlots = (name: string, hair: HairSpec): readonly Slot[] => [
  slot(`${name}.hair.bendGain`, "hairBendGain", hair.bendGain),
  slot(`${name}.hair.bendPow`, "pow", hair.bendPow),
  slot(`${name}.hair.sweepGain`, "hairSweepGain", hair.sweepGain),
  slot(`${name}.hair.sweepPow`, "pow", hair.sweepPow),
  slot(`${name}.hair.liftGain`, "hairLiftGain", hair.liftGain),
  slot(`${name}.hair.liftPow`, "pow", hair.liftPow),
  ...(hair.driveLimit === null ? [] : [slot(`${name}.hair.driveLimit`, "driveLimit", hair.driveLimit)]),
];

const swaySlots = (name: string, sway: SwaySpec): readonly Slot[] => [
  slot(`${name}.sway.pow`, "pow", sway.pow),
  slot(`${name}.sway.gainX`, "swayGain", sway.gainX),
  slot(`${name}.sway.walkGainX`, "swayGain", sway.walkGainX),
  slot(`${name}.sway.liftGain`, "swayLiftGain", sway.liftGain),
  slot(`${name}.sway.scale`, "swayScale", sway.scale),
];

const bendSlots = (name: string, bend: SideBendSpec): readonly Slot[] => [
  slot(`${name}.bend.swayGain`, "sideBendGain", bend.swayGain),
  slot(`${name}.bend.velGain`, "sideBendGain", bend.velGain),
  slot(`${name}.bend.pow`, "pow", bend.pow),
];

const frontRootSlots = (front: FrontRigJson): readonly Slot[] => [
  slot("canvasWidth", "extent", front.canvasWidth),
  slot("canvasHeight", "extent", front.canvasHeight),
  ...pairSlots("headPivot", "coordinate", front.headPivot),
  ...pairSlots("eyeLCenter", "coordinate", front.eyeLCenter),
  ...pairSlots("eyeRCenter", "coordinate", front.eyeRCenter),
  ...pairSlots("mouthCenter", "coordinate", front.mouthCenter),
];

const frontPartSlots = (part: FrontPartJson): readonly Slot[] => {
  const name = quote(part.id);
  return [
    slot(`${name}.zIndex`, "zIndex", part.zIndex),
    ...pairSlots(`${name}.pivot`, "coordinate", part.pivot),
    ...boundsSlots(name, part.bounds),
    ...optionalSlots(part.opacity, (opacity) => [slot(`${name}.opacity`, "opacity", opacity)]),
    ...optionalSlots(part.parallax, (parallax) => [
      ...pairSlots(`${name}.parallax.x`, "parallax", parallax.x),
      ...pairSlots(`${name}.parallax.y`, "parallax", parallax.y),
    ]),
    ...optionalSlots(part.hair, (hair) => hairSlots(name, hair)),
    ...optionalSlots(part.sway, (sway) => swaySlots(name, sway)),
  ];
};

const sideRootSlots = (side: SideRigJson): readonly Slot[] => [
  slot("canvasWidth", "extent", side.canvasWidth),
  slot("canvasHeight", "extent", side.canvasHeight),
  slot("floorY", "coordinate", side.floorY),
  slot("bodyHeight", "extent", side.bodyHeight),
  ...pairSlots("hipsPivot", "coordinate", side.hipsPivot),
  ...pairSlots("kneePivot", "coordinate", side.kneePivot),
  ...pairSlots("shoulderPivot", "coordinate", side.shoulderPivot),
  ...pairSlots("neckPivot", "coordinate", side.neckPivot),
  ...pairSlots("headPivot", "coordinate", side.headPivot),
];

const sidePartSlots = (part: SidePartJson): readonly Slot[] => {
  const name = quote(part.id);
  return [
    slot(`${name}.zIndex`, "zIndex", part.zIndex),
    ...pairSlots(`${name}.pivot`, "coordinate", part.pivot),
    ...boundsSlots(name, part.bounds),
    ...optionalSlots(part.shade, (shade) => [slot(`${name}.shade`, "shade", shade)]),
    ...optionalSlots(part.bend, (bend) => bendSlots(name, bend)),
  ];
};

const layoutSlots = (layout: ModelLayout): readonly Slot[] => [
  ...FRAMINGS.flatMap((framing) => [
    slot(`layout.front.${framing}.bottomY`, "coordinate", layout.front[framing].bottomY),
    slot(`layout.front.${framing}.refWidth`, "extent", layout.front[framing].refWidth),
    slot(`layout.front.${framing}.refHeight`, "extent", layout.front[framing].refHeight),
  ]),
  ...FRAMINGS.map((framing) => slot(`layout.side.heightRatio.${framing}`, "layoutRatio", layout.side.heightRatio[framing])),
  slot("layout.peek.clipY", "coordinate", layout.peek.clipY),
  slot("layout.peek.headRefSpan", "extent", layout.peek.headRefSpan),
  slot("layout.hit.front.minX", "coordinate", layout.hit.front.minX),
  slot("layout.hit.front.maxX", "coordinate", layout.hit.front.maxX),
  slot("layout.hit.front.minY", "coordinate", layout.hit.front.minY),
  ...FRAMINGS.map((framing) => slot(`layout.hit.front.maxY.${framing}`, "coordinate", layout.hit.front.maxY[framing])),
  slot("layout.hit.peek.minX", "coordinate", layout.hit.peek.minX),
  slot("layout.hit.peek.maxX", "coordinate", layout.hit.peek.maxX),
  slot("layout.hit.peek.minY", "coordinate", layout.hit.peek.minY),
  slot("layout.hit.peek.maxY", "coordinate", layout.hit.peek.maxY),
  slot("layout.hit.sideHalfWidthRatio", "layoutRatio", layout.hit.sideHalfWidthRatio),
];

const layoutOrderings = (layout: ModelLayout): readonly Ordering[] => [
  { name: "hit.front の minX < maxX", low: layout.hit.front.minX, high: layout.hit.front.maxX },
  ...FRAMINGS.map((framing) => ({ name: `hit.front の minY < maxY.${framing}`, low: layout.hit.front.minY, high: layout.hit.front.maxY[framing] })),
  { name: "hit.peek の minX < maxX", low: layout.hit.peek.minX, high: layout.hit.peek.maxX },
  { name: "hit.peek の minY < maxY", low: layout.hit.peek.minY, high: layout.hit.peek.maxY },
];

const rangeViolations = (file: string, slots: readonly Slot[]): readonly ModelViolation[] =>
  slots.flatMap(({ name, range, value }) => {
    const [min, max] = RIG_PARAM_RANGES[range];
    return value >= min && value <= max ? [] : [violation(file, "param-out-of-range", `${name} ${value} は ${min}〜${max} の外`)];
  });

const countViolations = (files: readonly PartFile[]): readonly ModelViolation[] =>
  files.flatMap(({ file, parts, maxParts }) =>
    parts.length >= 1 && parts.length <= maxParts ? [] : [violation(file, "part-count-out-of-range", `パーツ ${parts.length} 個は 1〜${maxParts} 個の外`)],
  );

const nameViolations = (files: readonly PartFile[]): readonly ModelViolation[] =>
  files.flatMap(({ file, parts }) =>
    parts.filter(({ id }) => !MODEL_NAME_PATTERN.test(id)).map(({ id }) => violation(file, "part-name-invalid", `id ${quote(id)} は名前の形に合わない`)),
  );

const duplicatedIds = (parts: readonly CheckedPart[]): readonly string[] => {
  const counts = new Map<string, number>();
  for (const { id } of parts) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts].filter(([, count]) => count > 1).map(([id]) => id);
};

const duplicateViolations = (files: readonly PartFile[]): readonly ModelViolation[] =>
  files.flatMap(({ file, parts }) => duplicatedIds(parts).map((id) => violation(file, "part-id-duplicated", `id ${quote(id)} が重なる`)));

const isHeld = (part: FrontPartJson, field: keyof FrontPartJson): boolean => part[field] !== undefined && part[field] !== false;

const allowedFields = (part: FrontPartJson): readonly string[] => FRONT_ANCHOR_FIELDS[part.anchor];

const foreignFieldViolations = (parts: readonly FrontPartJson[]): readonly ModelViolation[] =>
  parts.flatMap((part) =>
    FRONT_FIELDS.filter((field) => !allowedFields(part).includes(field) && isHeld(part, field)).map((field) =>
      violation(MODEL_FILES.front, "field-not-allowed", `${quote(part.id)} の anchor ${part.anchor} は ${field} を持てない`),
    ),
  );

const faceOverlapViolations = (parts: readonly FrontPartJson[]): readonly ModelViolation[] =>
  parts
    .filter((part) => FACE_FIELDS.filter((field) => isHeld(part, field)).length >= 2)
    .map((part) => violation(MODEL_FILES.front, "field-not-allowed", `${quote(part.id)} は eye・mouth・brow を 2 つ以上持てない`));

const hairDriveViolations = (parts: readonly FrontPartJson[]): readonly ModelViolation[] =>
  parts
    .filter(({ hair }) => hair !== undefined && hair.driveLimit !== null && hair.sideGuard !== null)
    .map((part) => violation(MODEL_FILES.front, "field-not-allowed", `${quote(part.id)} の hair は driveLimit と sideGuard を両方持てない`));

const missingHandViolations = (parts: readonly FrontPartJson[]): readonly ModelViolation[] =>
  parts
    .filter((part) => part.anchor === "peek-hand" && part.hand === undefined)
    .map((part) => violation(MODEL_FILES.front, "field-missing", `${quote(part.id)} は peek-hand なので hand が要る`));

const bendRoleViolations = (parts: readonly SidePartJson[]): readonly ModelViolation[] =>
  parts
    .filter((part) => part.bend !== undefined && !SIDE_HAIR_ROLES.some((role) => role === part.role))
    .map((part) => violation(MODEL_FILES.side, "field-not-allowed", `${quote(part.id)} の role ${part.role} は bend を持てない`));

const paramViolations = (front: FrontRigJson, side: SideRigJson): readonly ModelViolation[] => [
  ...rangeViolations(MODEL_FILES.front, [...frontRootSlots(front), ...front.parts.flatMap(frontPartSlots)]),
  ...rangeViolations(MODEL_FILES.side, [...sideRootSlots(side), ...side.parts.flatMap(sidePartSlots)]),
];

const isMeshSize = (value: number): boolean => Number.isInteger(value) && value >= 1 && value <= RIG_ASSET.maxMeshCells;

const meshViolations = (files: readonly PartFile[]): readonly ModelViolation[] =>
  files.flatMap(({ file, parts }) =>
    parts.flatMap((part) =>
      MESH_KEYS.filter((key) => !isMeshSize(part[key])).map((key) =>
        violation(file, "mesh-out-of-range", `${quote(part.id)}.${key} ${part[key]} は 1〜${RIG_ASSET.maxMeshCells} の整数の外`),
      ),
    ),
  );

const clipTargetViolations = (parts: readonly FrontPartJson[]): readonly ModelViolation[] => {
  const ids = new Set(parts.map(({ id }) => id));
  return parts
    .filter(({ id, clipBy }) => clipBy !== undefined && (clipBy === id || !ids.has(clipBy)))
    .map(({ id, clipBy }) => violation(MODEL_FILES.front, "clip-target-missing", `${quote(id)} の clipBy ${quote(clipBy ?? "")} は別の id を指さない`));
};

const clipChainViolations = (parts: readonly FrontPartJson[]): readonly ModelViolation[] => {
  const clipped = new Set(parts.filter(({ clipBy }) => clipBy !== undefined).map(({ id }) => id));
  return parts
    .filter(({ id, clipBy }) => clipBy !== undefined && clipBy !== id && clipped.has(clipBy))
    .map(({ id, clipBy }) => violation(MODEL_FILES.front, "clip-chain", `${quote(id)} の clipBy ${quote(clipBy ?? "")} は clipBy を持つ`));
};

const isImageName = (name: string): boolean =>
  name.endsWith(MODEL_NAME.imageExtension) && MODEL_NAME_PATTERN.test(name.slice(0, name.length - MODEL_NAME.imageExtension.length));

const imageNameViolations = (files: readonly PartFile[]): readonly ModelViolation[] =>
  files.flatMap(({ file, parts }) =>
    parts.flatMap(({ id, image }) =>
      image === undefined || isImageName(image) ? [] : [violation(file, "image-name-invalid", `${quote(id)} の image ${quote(image)} は名前の形に合わない`)],
    ),
  );

const layoutViolations = (meta: ModelMetaJson): readonly ModelViolation[] => {
  const layout = resolveLayout(meta.layout);
  return [
    ...rangeViolations(MODEL_FILES.meta, layoutSlots(layout)),
    ...layoutOrderings(layout)
      .filter(({ low, high }) => low >= high)
      .map(({ name, low, high }) => violation(MODEL_FILES.meta, "param-out-of-range", `layout の ${name} を満たさない (${low}, ${high})`)),
  ];
};

export const checkManifests = (meta: ModelMetaJson, front: FrontRigJson, side: SideRigJson): readonly ModelViolation[] => {
  const files: readonly PartFile[] = [
    { file: MODEL_FILES.front, parts: front.parts, maxParts: MODEL_LIMITS.maxFrontParts },
    { file: MODEL_FILES.side, parts: side.parts, maxParts: MODEL_LIMITS.maxSideParts },
  ];
  return [
    ...countViolations(files),
    ...nameViolations(files),
    ...duplicateViolations(files),
    ...foreignFieldViolations(front.parts),
    ...faceOverlapViolations(front.parts),
    ...hairDriveViolations(front.parts),
    ...missingHandViolations(front.parts),
    ...bendRoleViolations(side.parts),
    ...paramViolations(front, side),
    ...meshViolations(files),
    ...clipTargetViolations(front.parts),
    ...clipChainViolations(front.parts),
    ...imageNameViolations(files),
    ...layoutViolations(meta),
  ];
};

const readBounded = async (port: ModelFolderPort, path: string, maxBytes: number): Promise<ModelFileRead> => {
  const read = await port.read(path, maxBytes);
  return read.kind === "ok" && read.bytes.byteLength > maxBytes ? { kind: "too-large", size: read.bytes.byteLength } : read;
};

const readFailure = (file: string, read: ModelFileRead, maxBytes: number): readonly ModelViolation[] => {
  if (read.kind === "missing") return [violation(file, "file-missing", "ファイルが無い")];
  if (read.kind === "too-large") return [violation(file, "file-too-large", `${read.size} バイトは上限 ${maxBytes} バイトを超える`)];
  return [];
};

const parseManifest = <T>(bytes: Uint8Array, guard: Guard<T>): T | null => {
  try {
    const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return guard(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const readManifest = async <T>(port: ModelFolderPort, file: string, maxBytes: number, guard: Guard<T>): Promise<ManifestRead<T>> => {
  const read = await readBounded(port, file, maxBytes);
  if (read.kind !== "ok") return { value: null, violations: readFailure(file, read, maxBytes) };
  const value = parseManifest(read.bytes, guard);
  return { value, violations: value === null ? [violation(file, "manifest-invalid", "JSON として読めないか、定義の形に合わない")] : [] };
};

const imagePaths = (model: RigModel): readonly string[] => [
  ...new Set([
    ...model.front.parts.map(({ image }) => MODEL_FILES.partsDir + image),
    ...model.side.parts.map(({ image }) => MODEL_FILES.sidePartsDir + image),
  ]),
];

const headerOf = (bytes: Uint8Array): ImageHeader | null => {
  try {
    return readImageHeader(bytes);
  } catch {
    return null;
  }
};

const headerViolations = (path: string, header: ImageHeader | null): readonly ModelViolation[] => {
  if (header === null || header.kind !== "png" || header.bitDepth !== RIG_ASSET.pngBitDepth || header.colorType !== RIG_ASSET.pngColorType) {
    return [violation(path, "image-not-png-rgba", `8 ビット・カラータイプ ${RIG_ASSET.pngColorType} の PNG でない`)];
  }
  return header.width > RIG_ASSET.maxTextureSizePx || header.height > RIG_ASSET.maxTextureSizePx
    ? [violation(path, "image-too-large", `${header.width}×${header.height} は上限 ${RIG_ASSET.maxTextureSizePx} を超える`)]
    : [];
};

const imageViolations = (path: string, read: ModelFileRead): readonly ModelViolation[] =>
  read.kind === "ok" ? headerViolations(path, headerOf(read.bytes)) : readFailure(path, read, RIG_ASSET.maxPartFileBytes);

const sizeOf = (read: ModelFileRead): number => {
  if (read.kind === "ok") return read.bytes.byteLength;
  return read.kind === "too-large" ? read.size : 0;
};

const scanImages = async (paths: readonly string[], index: number, port: ModelFolderPort, scanned: ImageScan): Promise<ImageScan> => {
  const path = paths[index];
  if (path === undefined) return scanned;
  const read = await readBounded(port, path, RIG_ASSET.maxPartFileBytes);
  return scanImages(paths, index + 1, port, {
    violations: [...scanned.violations, ...imageViolations(path, read)],
    total: scanned.total + sizeOf(read),
  });
};

const checkImages = async (model: RigModel, port: ModelFolderPort): Promise<readonly ModelViolation[]> => {
  const paths = imagePaths(model);
  const scanned = await scanImages(paths, 0, port, { violations: [], total: 0 });
  return [
    ...(paths.length > MODEL_LIMITS.maxImageFiles
      ? [violation(FOLDER, "images-too-large", `画像 ${paths.length} 個は上限 ${MODEL_LIMITS.maxImageFiles} 個を超える`)]
      : []),
    ...scanned.violations,
    ...(scanned.total > MODEL_LIMITS.maxTotalImageBytes
      ? [violation(FOLDER, "images-too-large", `画像の合計 ${scanned.total} バイトは上限 ${MODEL_LIMITS.maxTotalImageBytes} バイトを超える`)]
      : []),
  ];
};

export const checkBackgroundFile = async (port: ModelFolderPort, file: string): Promise<BackgroundCheck> => {
  const limits = RIG_ASSET.background;
  const read = await readBounded(port, file, limits.maxBytes);
  if (read.kind === "missing") return { present: false, violations: [] };
  const invalid = (detail: string) => ({ present: true, violations: [violation(file, "background-invalid", detail)] });
  if (read.kind === "too-large") return invalid(`${read.size} バイトは上限 ${limits.maxBytes} バイトを超える`);
  const header = headerOf(read.bytes);
  if (header?.kind !== "jpeg") return invalid("JPEG でない");
  return header.width > limits.maxWidthPx || header.height > limits.maxHeightPx
    ? invalid(`${header.width}×${header.height} は上限 ${limits.maxWidthPx}×${limits.maxHeightPx} を超える`)
    : { present: true, violations: [] };
};

const checkBackground = (port: ModelFolderPort): Promise<BackgroundCheck> => checkBackgroundFile(port, MODEL_FILES.background);

const stopped = (reason: ModelViolation): ModelFolderCheck => ({ violations: [reason], meta: null, hasBackground: false });

export const checkModelFolder = async (name: string, port: ModelFolderPort): Promise<ModelFolderCheck> => {
  if (!MODEL_NAME_PATTERN.test(name)) return stopped(violation(FOLDER, "model-name-invalid", `フォルダの名前 ${quote(name)} は名前の形に合わない`));
  if (!(await port.insideRoot())) return stopped(violation(FOLDER, "path-outside-root", "フォルダの実パスがモデルの根の下に無い"));
  const meta = await readManifest(port, MODEL_FILES.meta, MODEL_LIMITS.metaMaxBytes, isModelMetaJson);
  const front = await readManifest(port, MODEL_FILES.front, MODEL_LIMITS.manifestMaxBytes, isFrontRigJson);
  const side = await readManifest(port, MODEL_FILES.side, MODEL_LIMITS.manifestMaxBytes, isSideRigJson);
  if (meta.value === null || front.value === null || side.value === null) {
    return { violations: [...meta.violations, ...front.violations, ...side.violations], meta: meta.value, hasBackground: false };
  }
  const manifestViolations = checkManifests(meta.value, front.value, side.value);
  const images = manifestViolations.length === 0 ? await checkImages(resolveModel(meta.value, front.value, side.value), port) : [];
  const background = await checkBackground(port);
  return {
    violations: [...manifestViolations, ...images, ...background.violations],
    meta: meta.value,
    hasBackground: background.present,
  };
};
