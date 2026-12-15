import { RIG_ASSET, RIG_PART_GROUPS, SIDE_PART_ROLES } from "../../contract/types";
import type { PartBounds, RigManifest, RigPartSpec, SidePartSpec, SideRigManifest } from "../../contract/types";
import { type Guard, isBoolean, isFiniteNumber, isText, listOf, literal, oneOf, shape } from "./primitives";

type Point = readonly [number, number];

type OptionalKey = "clipBy" | "physicsScale" | "leftOnly";

const isPoint: Guard<Point> = (value): value is Point => Array.isArray(value) && value.length === 2 && value.every(isFiniteNumber);

const isPartBounds = shape<PartBounds>({ x: isFiniteNumber, y: isFiniteNumber, w: isFiniteNumber, h: isFiniteNumber });

const absentOr =
  <T>(key: OptionalKey, guard: Guard<T>) =>
  (value: object): boolean =>
    !Object.hasOwn(value, key) || guard(Reflect.get(value, key));

const isRigPartRequired = shape<Omit<RigPartSpec, OptionalKey>>({
  id: isText,
  group: oneOf(RIG_PART_GROUPS),
  zIndex: isFiniteNumber,
  pivot: isPoint,
  meshCols: isFiniteNumber,
  meshRows: isFiniteNumber,
  bounds: isPartBounds,
  visible: isBoolean,
  opacity: isFiniteNumber,
});

const isRigPartSpec: Guard<RigPartSpec> = (value): value is RigPartSpec =>
  isRigPartRequired(value) && absentOr("clipBy", isText)(value) && absentOr("physicsScale", isFiniteNumber)(value);

const isSidePartRequired = shape<Omit<SidePartSpec, OptionalKey>>({
  id: isText,
  textureId: isText,
  role: oneOf(SIDE_PART_ROLES),
  zIndex: isFiniteNumber,
  bounds: isPartBounds,
  pivot: isPoint,
  meshCols: isFiniteNumber,
  meshRows: isFiniteNumber,
  shade: isFiniteNumber,
});

const isSidePartSpec: Guard<SidePartSpec> = (value): value is SidePartSpec =>
  isSidePartRequired(value) && absentOr("leftOnly", isBoolean)(value);

export const isRigManifest = shape<RigManifest>({
  schema: literal(RIG_ASSET.frontSchema),
  headPivot: isPoint,
  neckPivot: isPoint,
  eyeLCenter: isPoint,
  eyeRCenter: isPoint,
  mouthCenter: isPoint,
  canvasWidth: isFiniteNumber,
  canvasHeight: isFiniteNumber,
  parts: listOf(isRigPartSpec),
});

export const isSideRigManifest = shape<SideRigManifest>({
  schema: literal(RIG_ASSET.sideSchema),
  canvasWidth: isFiniteNumber,
  canvasHeight: isFiniteNumber,
  floorY: isFiniteNumber,
  bodyHeight: isFiniteNumber,
  hipsPivot: isPoint,
  kneePivot: isPoint,
  shoulderPivot: isPoint,
  neckPivot: isPoint,
  headPivot: isPoint,
  parts: listOf(isSidePartSpec),
});
