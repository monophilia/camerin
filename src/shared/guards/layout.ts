import { CHARACTER_CLIPS, FIXED_LINES, INTERACTION_TYPES, LAYOUT_NODE_KINDS, NAVIGATION, PEEK_SIDES, TTS_ENGINE_IDS } from "../../contract/types";
import type {
  CharacterClip,
  FixedLineId,
  FloorRect,
  Interaction,
  Json,
  LayoutNode,
  Pose,
  Result,
  RoomLayout,
  VoiceManifest,
  VoiceManifestEntry,
} from "../../contract/types";
import { type Guard, isFiniteNumber, isText, listOf, literal, nullable, oneOf, shape } from "./primitives";

type Vector3 = readonly [number, number, number];

const isVector3: Guard<Vector3> = (value): value is Vector3 =>
  Array.isArray(value) && value.length === 3 && value.every(isFiniteNumber);

const isGridCount =
  (max: number): Guard<number> =>
  (value): value is number =>
    typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= max;

const isCharacterClip: Guard<CharacterClip> = (value): value is CharacterClip =>
  typeof value === "string" && Object.hasOwn(CHARACTER_CLIPS, value);

const isFixedLineId: Guard<FixedLineId> = (value): value is FixedLineId => typeof value === "string" && Object.hasOwn(FIXED_LINES, value);

const isPose = shape<Pose>({ x: isFiniteNumber, z: isFiniteNumber, facingDeg: isFiniteNumber });

const isFloorRect = shape<FloorRect>({ x: isFiniteNumber, z: isFiniteNumber, width: isFiniteNumber, depth: isFiniteNumber });

const isInteraction = shape<Interaction>({
  id: isText,
  type: oneOf(INTERACTION_TYPES),
  approach: isPose,
  characterClips: shape<Interaction["characterClips"]>({
    enter: isCharacterClip,
    loop: isCharacterClip,
    exit: isCharacterClip,
    accident: isCharacterClip,
    recover: isCharacterClip,
  }),
  nodeClips: nullable(shape<NonNullable<Interaction["nodeClips"]>>({ accident: isText, recover: isText })),
});

const isLayoutNode = shape<LayoutNode>({
  id: isText,
  kind: oneOf(LAYOUT_NODE_KINDS),
  model: isText,
  rootNode: isText,
  position: isVector3,
  rotationYDeg: isFiniteNumber,
  footprint: nullable(isFloorRect),
  interactions: listOf(isInteraction),
});

const isLayoutShape = shape<RoomLayout>({
  version: literal(1),
  grid: shape<RoomLayout["grid"]>({
    originX: isFiniteNumber,
    originZ: isFiniteNumber,
    cols: isGridCount(NAVIGATION.maxCols),
    rows: isGridCount(NAVIGATION.maxRows),
  }),
  camera: shape<RoomLayout["camera"]>({ position: isVector3, target: isVector3, verticalFovDeg: isFiniteNumber }),
  frontSpot: isPose,
  waypoints: listOf(shape<RoomLayout["waypoints"][number]>({ id: isText, x: isFiniteNumber, z: isFiniteNumber })),
  peekSpots: listOf(
    shape<RoomLayout["peekSpots"][number]>({ id: isText, side: oneOf(PEEK_SIDES), z: isFiniteNumber, clip: isCharacterClip }),
  ),
  nodes: listOf(isLayoutNode),
});

const isCellCenter = (origin: number, count: number, coordinate: number): boolean => {
  const index = (coordinate - origin) / NAVIGATION.cellSizeM - 0.5;
  return Number.isInteger(index) && index >= 0 && index < count;
};

const hasCellCenters = (layout: RoomLayout): boolean => {
  const { originX, originZ, cols, rows } = layout.grid;
  const standingPoints = [
    layout.frontSpot,
    ...layout.waypoints,
    ...layout.nodes.flatMap((node) => node.interactions.map((interaction) => interaction.approach)),
  ];
  return (
    standingPoints.every((point) => isCellCenter(originX, cols, point.x) && isCellCenter(originZ, rows, point.z)) &&
    layout.peekSpots.every((spot) => isCellCenter(originZ, rows, spot.z))
  );
};

export const isRoomLayout = (value: unknown): value is RoomLayout => isLayoutShape(value) && hasCellCenters(value);

export const parseRoomLayout = (value: Json): Result<RoomLayout, "layout-invalid"> =>
  isRoomLayout(value) ? { ok: true, value } : { ok: false, code: "layout-invalid" };

export const isVoiceManifest = shape<VoiceManifest>({
  version: literal(1),
  engine: oneOf(TTS_ENGINE_IDS),
  entries: listOf(
    shape<VoiceManifestEntry>({ lineId: isFixedLineId, textSha256: isText, speakerStyleId: isFiniteNumber, file: isText }),
  ),
});
