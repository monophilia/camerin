import {
  EYE_ALPHA_KINDS,
  FRONT_ANCHORS,
  MOUTH_SHAPES,
  PEEK_VISIBILITIES,
  RIG_ASSET,
  RIG_SIDES,
  SIDE_GUARD_KINDS,
  SIDE_PART_ROLES,
  SPRING_IDS,
} from "../../contract/types";
import type {
  EyeSpec,
  Framing,
  FrontFramingLayout,
  FrontPartJson,
  FrontRigJson,
  HairSpec,
  HitBox,
  ModelLayoutJson,
  ModelMetaJson,
  ParallaxSpec,
  PartBounds,
  SideBendSpec,
  SideGuardSpec,
  SidePartJson,
  SideRigJson,
  SwaySpec,
  Vec2,
} from "../../contract/types";
import { type Guard, isBoolean, isFiniteNumber, isText, limited, listOf, literal, nullable, oneOf, shape } from "./primitives";

type OptionalKeys<T> = { [K in keyof T]-?: object extends Pick<T, K> ? K : never }[keyof T];

type RequiredPart<T> = Omit<T, OptionalKeys<T>>;

type OptionalFieldGuards<T> = { readonly [K in OptionalKeys<T>]-?: Guard<Exclude<T[K], undefined>> };

type LayoutSection<K extends keyof ModelLayoutJson> = NonNullable<ModelLayoutJson[K]>;

type FramingNumbers = Partial<Readonly<Record<Framing, number>>>;

const isAnyObject = shape<object>({});

const absentOr = <T extends object>(optional: OptionalFieldGuards<T>) => {
  const entries = Object.entries(optional);
  return (value: object): boolean =>
    entries.every(([key, guard]) => typeof guard === "function" && (!Object.hasOwn(value, key) || guard(Reflect.get(value, key))));
};

const withOptional = <T extends object>(isRequired: Guard<RequiredPart<T>>, optional: OptionalFieldGuards<T>): Guard<T> => {
  const isAbsentOrValid = absentOr<T>(optional);
  return (value): value is T => isRequired(value) && isAbsentOrValid(value);
};

const isPair: Guard<Vec2> = (value): value is Vec2 => Array.isArray(value) && value.length === 2 && value.every(isFiniteNumber);

const isPartBounds = shape<PartBounds>({ x: isFiniteNumber, y: isFiniteNumber, w: isFiniteNumber, h: isFiniteNumber });

const isParallaxSpec = shape<ParallaxSpec>({ x: isPair, y: isPair });

const isEyeSpec = shape<EyeSpec>({ side: oneOf(RIG_SIDES), squash: isBoolean, gaze: isBoolean, alpha: oneOf(EYE_ALPHA_KINDS) });

const isSideGuardSpec = shape<SideGuardSpec>({ side: oneOf(RIG_SIDES), kind: oneOf(SIDE_GUARD_KINDS) });

const isHairSpec = shape<HairSpec>({
  bendSpring: nullable(oneOf(SPRING_IDS)),
  tipSpring: oneOf(SPRING_IDS),
  driveLimit: nullable(isFiniteNumber),
  sideGuard: nullable(isSideGuardSpec),
  bendGain: isFiniteNumber,
  bendPow: isFiniteNumber,
  sweepGain: isFiniteNumber,
  sweepPow: isFiniteNumber,
  liftGain: isFiniteNumber,
  liftPow: isFiniteNumber,
});

const isSwaySpec = shape<SwaySpec>({
  spring: oneOf(SPRING_IDS),
  pow: isFiniteNumber,
  gainX: isFiniteNumber,
  walkGainX: isFiniteNumber,
  liftSpring: oneOf(SPRING_IDS),
  liftGain: isFiniteNumber,
  scale: isFiniteNumber,
});

const isSideBendSpec = shape<SideBendSpec>({ swayGain: isFiniteNumber, velGain: isFiniteNumber, pow: isFiniteNumber });

const isFrontPartJson = withOptional<FrontPartJson>(
  shape<RequiredPart<FrontPartJson>>({
    id: isText,
    anchor: oneOf(FRONT_ANCHORS),
    zIndex: isFiniteNumber,
    pivot: isPair,
    meshCols: isFiniteNumber,
    meshRows: isFiniteNumber,
    bounds: isPartBounds,
  }),
  {
    image: isText,
    visible: isBoolean,
    opacity: isFiniteNumber,
    clipBy: isText,
    peek: oneOf(PEEK_VISIBILITIES),
    parallax: isParallaxSpec,
    eye: isEyeSpec,
    mouth: oneOf(MOUTH_SHAPES),
    brow: isBoolean,
    hair: isHairSpec,
    arm: oneOf(RIG_SIDES),
    chestLift: isBoolean,
    sway: isSwaySpec,
    hand: oneOf(RIG_SIDES),
  },
);

const isSidePartJson = withOptional<SidePartJson>(
  shape<RequiredPart<SidePartJson>>({
    id: isText,
    role: oneOf(SIDE_PART_ROLES),
    zIndex: isFiniteNumber,
    bounds: isPartBounds,
    pivot: isPair,
    meshCols: isFiniteNumber,
    meshRows: isFiniteNumber,
  }),
  { image: isText, shade: isFiniteNumber, leftOnly: isBoolean, visible: isBoolean, bend: isSideBendSpec },
);

const isFramingNumbers = withOptional<FramingNumbers>(isAnyObject, { waist: isFiniteNumber, chest: isFiniteNumber });

const isFrontFramingLayoutJson = withOptional<Partial<FrontFramingLayout>>(isAnyObject, {
  bottomY: isFiniteNumber,
  refWidth: isFiniteNumber,
  refHeight: isFiniteNumber,
});

const isModelLayoutJson = withOptional<ModelLayoutJson>(isAnyObject, {
  front: withOptional<LayoutSection<"front">>(isAnyObject, { waist: isFrontFramingLayoutJson, chest: isFrontFramingLayoutJson }),
  side: withOptional<LayoutSection<"side">>(isAnyObject, { heightRatio: isFramingNumbers }),
  peek: withOptional<LayoutSection<"peek">>(isAnyObject, { clipY: isFiniteNumber, headRefSpan: isFiniteNumber }),
  hit: withOptional<LayoutSection<"hit">>(isAnyObject, {
    front: withOptional<NonNullable<LayoutSection<"hit">["front"]>>(isAnyObject, {
      minX: isFiniteNumber,
      maxX: isFiniteNumber,
      minY: isFiniteNumber,
      maxY: isFramingNumbers,
    }),
    peek: withOptional<Partial<HitBox>>(isAnyObject, { minX: isFiniteNumber, maxX: isFiniteNumber, minY: isFiniteNumber, maxY: isFiniteNumber }),
    sideHalfWidthRatio: isFiniteNumber,
  }),
});

const isWithinDisplayNameLimit = limited("displayName");

const isDisplayName: Guard<string> = (value): value is string => isWithinDisplayNameLimit(value) && value.length > 0;

export const isFrontRigJson: Guard<FrontRigJson> = shape<FrontRigJson>({
  schema: literal(RIG_ASSET.frontSchema),
  canvasWidth: isFiniteNumber,
  canvasHeight: isFiniteNumber,
  headPivot: isPair,
  eyeLCenter: isPair,
  eyeRCenter: isPair,
  mouthCenter: isPair,
  parts: listOf(isFrontPartJson),
});

export const isSideRigJson: Guard<SideRigJson> = shape<SideRigJson>({
  schema: literal(RIG_ASSET.sideSchema),
  canvasWidth: isFiniteNumber,
  canvasHeight: isFiniteNumber,
  floorY: isFiniteNumber,
  bodyHeight: isFiniteNumber,
  hipsPivot: isPair,
  kneePivot: isPair,
  shoulderPivot: isPair,
  neckPivot: isPair,
  headPivot: isPair,
  parts: listOf(isSidePartJson),
});

export const isModelMetaJson: Guard<ModelMetaJson> = withOptional<ModelMetaJson>(
  shape<RequiredPart<ModelMetaJson>>({ schema: literal(RIG_ASSET.metaSchema), displayName: isDisplayName }),
  { layout: isModelLayoutJson },
);
