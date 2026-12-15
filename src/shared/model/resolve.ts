import {
  DEFAULT_MODEL_LAYOUT,
  FRONT_PART_DEFAULTS,
  MODEL_NAME,
  SIDE_HAIR_BEND,
  SIDE_HAIR_ROLES,
  SIDE_PART_DEFAULTS,
} from "../../contract/types";
import type {
  Framing,
  FrontFramingLayout,
  FrontPart,
  FrontPartJson,
  FrontRig,
  FrontRigJson,
  HitBox,
  ModelLayout,
  ModelLayoutJson,
  ModelMetaJson,
  RigModel,
  SideBendSpec,
  SideHairRole,
  SidePart,
  SidePartJson,
  SidePartRole,
  SideRig,
  SideRigJson,
} from "../../contract/types";

type FramingNumbers = Readonly<Record<Framing, number>>;

const isSideHairRole = (role: SidePartRole): role is SideHairRole => SIDE_HAIR_ROLES.some((hairRole) => hairRole === role);

const defaultSideBend = (role: SidePartRole): SideBendSpec | null => (isSideHairRole(role) ? SIDE_HAIR_BEND[role] : null);

const resolveFrontPart = (part: FrontPartJson): FrontPart => ({
  id: part.id,
  image: part.image ?? part.id + MODEL_NAME.imageExtension,
  anchor: part.anchor,
  zIndex: part.zIndex,
  pivot: part.pivot,
  meshCols: part.meshCols,
  meshRows: part.meshRows,
  bounds: part.bounds,
  visible: part.visible ?? FRONT_PART_DEFAULTS.visible,
  opacity: part.opacity ?? FRONT_PART_DEFAULTS.opacity,
  clipBy: part.clipBy ?? null,
  peek: part.peek ?? FRONT_PART_DEFAULTS.peek[part.anchor],
  parallax: part.parallax ?? FRONT_PART_DEFAULTS.parallax,
  eye: part.eye ?? null,
  mouth: part.mouth ?? null,
  brow: part.brow ?? false,
  hair: part.hair ?? null,
  arm: part.arm ?? null,
  chestLift: part.chestLift ?? false,
  sway: part.sway ?? null,
  hand: part.hand ?? null,
});

const resolveSidePart = (part: SidePartJson): SidePart => ({
  id: part.id,
  image: part.image ?? part.id + MODEL_NAME.imageExtension,
  role: part.role,
  zIndex: part.zIndex,
  bounds: part.bounds,
  pivot: part.pivot,
  meshCols: part.meshCols,
  meshRows: part.meshRows,
  shade: part.shade ?? SIDE_PART_DEFAULTS.shade,
  leftOnly: part.leftOnly ?? SIDE_PART_DEFAULTS.leftOnly,
  visible: part.visible ?? SIDE_PART_DEFAULTS.visible,
  bend: part.bend ?? defaultSideBend(part.role),
});

const resolveFrontRig = (front: FrontRigJson): FrontRig => ({
  canvasWidth: front.canvasWidth,
  canvasHeight: front.canvasHeight,
  headPivot: front.headPivot,
  eyeLCenter: front.eyeLCenter,
  eyeRCenter: front.eyeRCenter,
  mouthCenter: front.mouthCenter,
  parts: front.parts.map(resolveFrontPart),
});

const resolveSideRig = (side: SideRigJson): SideRig => ({
  canvasWidth: side.canvasWidth,
  canvasHeight: side.canvasHeight,
  floorY: side.floorY,
  bodyHeight: side.bodyHeight,
  hipsPivot: side.hipsPivot,
  kneePivot: side.kneePivot,
  shoulderPivot: side.shoulderPivot,
  neckPivot: side.neckPivot,
  headPivot: side.headPivot,
  parts: side.parts.map(resolveSidePart),
});

const resolveFraming = (base: FrontFramingLayout, given: Partial<FrontFramingLayout> | undefined): FrontFramingLayout => ({
  bottomY: given?.bottomY ?? base.bottomY,
  refWidth: given?.refWidth ?? base.refWidth,
  refHeight: given?.refHeight ?? base.refHeight,
});

const resolveFramingNumbers = (base: FramingNumbers, given: Partial<FramingNumbers> | undefined): FramingNumbers => ({
  waist: given?.waist ?? base.waist,
  chest: given?.chest ?? base.chest,
});

const resolveHitBox = (base: HitBox, given: Partial<HitBox> | undefined): HitBox => ({
  minX: given?.minX ?? base.minX,
  maxX: given?.maxX ?? base.maxX,
  minY: given?.minY ?? base.minY,
  maxY: given?.maxY ?? base.maxY,
});

export const resolveLayout = (layout: ModelLayoutJson | undefined): ModelLayout => ({
  front: {
    waist: resolveFraming(DEFAULT_MODEL_LAYOUT.front.waist, layout?.front?.waist),
    chest: resolveFraming(DEFAULT_MODEL_LAYOUT.front.chest, layout?.front?.chest),
  },
  side: { heightRatio: resolveFramingNumbers(DEFAULT_MODEL_LAYOUT.side.heightRatio, layout?.side?.heightRatio) },
  peek: {
    clipY: layout?.peek?.clipY ?? DEFAULT_MODEL_LAYOUT.peek.clipY,
    headRefSpan: layout?.peek?.headRefSpan ?? DEFAULT_MODEL_LAYOUT.peek.headRefSpan,
  },
  hit: {
    front: {
      minX: layout?.hit?.front?.minX ?? DEFAULT_MODEL_LAYOUT.hit.front.minX,
      maxX: layout?.hit?.front?.maxX ?? DEFAULT_MODEL_LAYOUT.hit.front.maxX,
      minY: layout?.hit?.front?.minY ?? DEFAULT_MODEL_LAYOUT.hit.front.minY,
      maxY: resolveFramingNumbers(DEFAULT_MODEL_LAYOUT.hit.front.maxY, layout?.hit?.front?.maxY),
    },
    peek: resolveHitBox(DEFAULT_MODEL_LAYOUT.hit.peek, layout?.hit?.peek),
    sideHalfWidthRatio: layout?.hit?.sideHalfWidthRatio ?? DEFAULT_MODEL_LAYOUT.hit.sideHalfWidthRatio,
  },
});

export const resolveModel = (meta: ModelMetaJson, front: FrontRigJson, side: SideRigJson): RigModel => ({
  displayName: meta.displayName,
  front: resolveFrontRig(front),
  side: resolveSideRig(side),
  layout: resolveLayout(meta.layout),
});
