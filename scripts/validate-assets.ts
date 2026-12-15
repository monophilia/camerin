import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { NodeIO } from "@gltf-transform/core";
import type { Accessor, Animation, Document, Node, Primitive } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import {
  ASSET_EXTENSIONS,
  ASSET_PATHS,
  CHAIR_ASSET,
  CHARACTER_ASSET,
  CHARACTER_CLIPS,
  DESK_ASSET,
  ROOM_ASSET,
  VISEMES,
} from "../src/contract/types";
import type { AssetViolation, AssetViolationKind, Json, Result } from "../src/contract/types";
import { parseRoomLayout } from "../src/shared/guards/layout";

type Vec3 = readonly [number, number, number];
type Matrix = readonly number[];
type GlbSpec = {
  readonly path: string;
  readonly rootNode: string;
  readonly maxTriangles: number;
  readonly maxTextureSizePx: number;
  readonly maxFileBytes: number;
  readonly maxJoints?: number;
  readonly maxMaterials?: number;
  readonly maxTextures?: number;
  readonly specific: (file: string, document: Document) => readonly AssetViolation[];
};
type Glb = { readonly bytes: Uint8Array; readonly extensions: readonly string[]; readonly document: Document | null };
type Entry = { readonly spec: GlbSpec; readonly glb: Glb | null };

const MODE_TRIANGLES = 4;
const MODE_TRIANGLE_STRIP = 5;
const MODE_TRIANGLE_FAN = 6;
const INFLUENCE_SETS = [0, 1];
const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

const violation = (file: string, kind: AssetViolationKind, detail: string): AssetViolation => ({ file, kind, detail });

const overLimit = (file: string, kind: AssetViolationKind, actual: number, limit: number | undefined): readonly AssetViolation[] =>
  limit === undefined || actual <= limit ? [] : [violation(file, kind, `${actual} > ${limit}`)];

const elementOf = (accessor: Accessor, index: number): number[] => accessor.getElement(index, new Array<number>());

const cell = (matrix: Matrix, column: number, row: number): number => matrix[column * 4 + row] ?? 0;

const multiply = (a: Matrix, b: Matrix): Matrix =>
  Array.from({ length: 16 }, (_, index) => {
    const column = Math.floor(index / 4);
    const row = index % 4;
    return [0, 1, 2, 3].reduce((sum, k) => sum + cell(a, k, row) * cell(b, column, k), 0);
  });

const transformPoint = (matrix: Matrix, [x, y, z]: Vec3): Vec3 => [
  cell(matrix, 0, 0) * x + cell(matrix, 1, 0) * y + cell(matrix, 2, 0) * z + cell(matrix, 3, 0),
  cell(matrix, 0, 1) * x + cell(matrix, 1, 1) * y + cell(matrix, 2, 1) * z + cell(matrix, 3, 1),
  cell(matrix, 0, 2) * x + cell(matrix, 1, 2) * y + cell(matrix, 2, 2) * z + cell(matrix, 3, 2),
];

const sceneRoots = (document: Document): readonly Node[] => document.getRoot().listScenes().flatMap((scene) => scene.listChildren());

const meshNodes = (document: Document): readonly Node[] => document.getRoot().listNodes().filter((node) => node.getMesh() !== null);

const primitivesOf = (node: Node): readonly Primitive[] => node.getMesh()?.listPrimitives() ?? [];

const labelOf = (name: string, index: number): string => (name === "" ? `#${index}` : name);

const triangleCount = (primitive: Primitive): number => {
  const count = primitive.getIndices()?.getCount() ?? primitive.getAttribute("POSITION")?.getCount() ?? 0;
  const mode = primitive.getMode();
  if (mode === MODE_TRIANGLES) return Math.floor(count / 3);
  return mode === MODE_TRIANGLE_STRIP || mode === MODE_TRIANGLE_FAN ? Math.max(count - 2, 0) : 0;
};

const jointNames = (document: Document): ReadonlySet<string> =>
  new Set(document.getRoot().listSkins().flatMap((skin) => skin.listJoints().map((joint) => joint.getName())));

const jointCount = (document: Document): number =>
  new Set(document.getRoot().listSkins().flatMap((skin) => skin.listJoints())).size;

const morphNames = (document: Document): ReadonlySet<string> =>
  new Set(
    document
      .getRoot()
      .listMeshes()
      .flatMap((mesh) => mesh.listPrimitives().flatMap((primitive) => primitive.listTargets().map((target) => target.getName()))),
  );

const clipDuration = (animation: Animation): number => {
  const spans = animation.listSamplers().flatMap((sampler) => {
    const input = sampler.getInput();
    return input === null ? [] : [{ start: input.getMin(new Array<number>())[0] ?? 0, end: input.getMax(new Array<number>())[0] ?? 0 }];
  });
  return spans.length === 0 ? 0 : Math.max(...spans.map(({ end }) => end)) - Math.min(...spans.map(({ start }) => start));
};

const clipDurationOf = (document: Document, name: string): number | null => {
  const animation = document.getRoot().listAnimations().find((candidate) => candidate.getName() === name);
  return animation === undefined ? null : clipDuration(animation);
};

const skinMatrices = (node: Node): readonly Matrix[] | null => {
  const skin = node.getSkin();
  if (skin === null) return null;
  const inverseBind = skin.getInverseBindMatrices();
  return skin.listJoints().map((joint, index) => multiply(joint.getWorldMatrix(), inverseBind === null ? IDENTITY : elementOf(inverseBind, index)));
};

const influenceSets = (primitive: Primitive): readonly { readonly joints: Accessor; readonly weights: Accessor }[] =>
  INFLUENCE_SETS.flatMap((set) => {
    const joints = primitive.getAttribute(`JOINTS_${set}`);
    const weights = primitive.getAttribute(`WEIGHTS_${set}`);
    return joints === null || weights === null ? [] : [{ joints, weights }];
  });

const skinnedPoint = (matrices: readonly Matrix[], primitive: Primitive, vertex: number, point: Vec3): Vec3 =>
  influenceSets(primitive)
    .flatMap(({ joints, weights }) => {
      const jointIndices = elementOf(joints, vertex);
      const jointWeights = elementOf(weights, vertex);
      return jointIndices.map((joint, slot) => ({ matrix: matrices[joint], weight: jointWeights[slot] ?? 0 }));
    })
    .reduce<Vec3>((sum, { matrix, weight }) => {
      if (matrix === undefined) return sum;
      const [x, y, z] = transformPoint(matrix, point);
      return [sum[0] + x * weight, sum[1] + y * weight, sum[2] + z * weight];
    }, [0, 0, 0]);

const worldHeights = (node: Node): readonly number[] => {
  const matrices = skinMatrices(node);
  return primitivesOf(node).flatMap((primitive) => {
    const position = primitive.getAttribute("POSITION");
    if (position === null) return [];
    return Array.from({ length: position.getCount() }, (_, vertex) => {
      const [x, y, z] = elementOf(position, vertex);
      const point: Vec3 = [x ?? 0, y ?? 0, z ?? 0];
      const placed = matrices === null ? transformPoint(node.getWorldMatrix(), point) : skinnedPoint(matrices, primitive, vertex, point);
      return placed[1];
    });
  });
};

const heightOf = (document: Document): number => {
  const heights = meshNodes(document).flatMap(worldHeights);
  return heights.length === 0 ? 0 : heights.reduce((a, b) => Math.max(a, b)) - heights.reduce((a, b) => Math.min(a, b));
};

const rootViolations = (spec: GlbSpec, document: Document): readonly AssetViolation[] => {
  const root = sceneRoots(document).find((node) => node.getName() === spec.rootNode);
  if (root === undefined) return [violation(spec.path, "root-node-missing", spec.rootNode)];
  return document
    .getRoot()
    .listAnimations()
    .filter((animation) => animation.listChannels().some((channel) => channel.getTargetNode() === root))
    .map((animation) => violation(spec.path, "root-animated", animation.getName()));
};

const budgetViolations = (spec: GlbSpec, document: Document): readonly AssetViolation[] => {
  const root = document.getRoot();
  const triangles = meshNodes(document).reduce((sum, node) => sum + primitivesOf(node).reduce((inner, primitive) => inner + triangleCount(primitive), 0), 0);
  return [
    ...overLimit(spec.path, "triangles-over", triangles, spec.maxTriangles),
    ...overLimit(spec.path, "joints-over", jointCount(document), spec.maxJoints),
    ...overLimit(spec.path, "materials-over", root.listMaterials().length, spec.maxMaterials),
    ...overLimit(spec.path, "textures-over", root.listTextures().length, spec.maxTextures),
    ...root.listTextures().flatMap((texture, index) => {
      const size = texture.getSize();
      return size !== null && Math.max(size[0], size[1]) > spec.maxTextureSizePx
        ? [violation(spec.path, "texture-too-large", `${labelOf(texture.getName(), index)} ${size[0]}x${size[1]} > ${spec.maxTextureSizePx}`)]
        : [];
    }),
  ];
};

const materialViolations = (spec: GlbSpec, document: Document): readonly AssetViolation[] =>
  document
    .getRoot()
    .listMaterials()
    .flatMap((material, index) =>
      material.getExtension(ASSET_EXTENSIONS.requiredOnEveryMaterial) === null
        ? [violation(spec.path, "material-not-unlit", labelOf(material.getName(), index))]
        : [],
    );

const extensionViolations = (spec: GlbSpec, extensions: readonly string[]): readonly AssetViolation[] => {
  const allowed: readonly string[] = ASSET_EXTENSIONS.allowed;
  return extensions.filter((name) => !allowed.includes(name)).map((name) => violation(spec.path, "extension-not-allowed", name));
};

const missingNames = (file: string, kind: AssetViolationKind, required: readonly string[], present: ReadonlySet<string>): readonly AssetViolation[] =>
  required.filter((name) => !present.has(name)).map((name) => violation(file, kind, name));

const characterViolations = (file: string, document: Document): readonly AssetViolation[] => {
  const height = heightOf(document);
  const clips = Object.entries(CHARACTER_CLIPS).flatMap(([name, { minSec, maxSec }]) => {
    const duration = clipDurationOf(document, name);
    if (duration === null) return [violation(file, "clip-missing", name)];
    return duration >= minSec && duration <= maxSec
      ? []
      : [violation(file, "clip-duration-out-of-range", `${name} ${duration.toFixed(3)} sec, ${minSec}-${maxSec} sec`)];
  });
  return [
    ...(height >= CHARACTER_ASSET.heightM.min && height <= CHARACTER_ASSET.heightM.max
      ? []
      : [violation(file, "height-out-of-range", `${height.toFixed(3)} m, ${CHARACTER_ASSET.heightM.min}-${CHARACTER_ASSET.heightM.max} m`)]),
    ...missingNames(file, "bone-missing", CHARACTER_ASSET.requiredBones, jointNames(document)),
    ...clips,
    ...missingNames(file, "morph-missing", [...VISEMES, CHARACTER_ASSET.blinkMorph], morphNames(document)),
  ];
};

const chairViolations = (file: string, document: Document): readonly AssetViolation[] =>
  Object.keys(CHAIR_ASSET.clips)
    .filter((name) => clipDurationOf(document, name) === null)
    .map((name) => violation(file, "clip-missing", name));

const pairedClipViolations = (chair: Document, character: Document): readonly AssetViolation[] =>
  Object.entries(CHAIR_ASSET.clips).flatMap(([chairClip, characterClip]) => {
    const chairSec = clipDurationOf(chair, chairClip);
    const characterSec = clipDurationOf(character, characterClip);
    return chairSec === null || characterSec === null || Math.abs(chairSec - characterSec) <= CHAIR_ASSET.pairedClipToleranceSec
      ? []
      : [
          violation(
            ASSET_PATHS.chair,
            "paired-clip-mismatch",
            `${chairClip} ${chairSec.toFixed(3)} sec, ${characterClip} ${characterSec.toFixed(3)} sec, tolerance ${CHAIR_ASSET.pairedClipToleranceSec} sec`,
          ),
        ];
  });

const noSpecificChecks = (): readonly AssetViolation[] => [];

const GLB_SPECS: readonly GlbSpec[] = [
  { path: ASSET_PATHS.character, ...CHARACTER_ASSET, specific: characterViolations },
  { path: ASSET_PATHS.room, ...ROOM_ASSET, specific: noSpecificChecks },
  { path: ASSET_PATHS.chair, ...CHAIR_ASSET, specific: chairViolations },
  { path: ASSET_PATHS.desk, ...DESK_ASSET, specific: noSpecificChecks },
];

const readIfPresent = async (path: string): Promise<Uint8Array | null> => {
  try {
    return await readFile(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
};

const loadGlb = async (io: NodeIO, assetRoot: string, spec: GlbSpec): Promise<Entry> => {
  const bytes = await readIfPresent(join(assetRoot, spec.path));
  if (bytes === null) return { spec, glb: null };
  const json = await io.binaryToJSON(bytes);
  const extensions = json.json.extensionsUsed ?? [];
  const allowed: readonly string[] = ASSET_EXTENSIONS.allowed;
  const document = extensions.every((name) => allowed.includes(name)) ? await io.readJSON(json) : null;
  return { spec, glb: { bytes, extensions, document } };
};

const entryViolations = ({ spec, glb }: Entry): readonly AssetViolation[] => {
  if (glb === null) return [violation(spec.path, "file-missing", "file not found")];
  return [
    ...overLimit(spec.path, "file-too-large", glb.bytes.byteLength, spec.maxFileBytes),
    ...extensionViolations(spec, glb.extensions),
    ...(glb.document === null
      ? []
      : [
          ...rootViolations(spec, glb.document),
          ...budgetViolations(spec, glb.document),
          ...materialViolations(spec, glb.document),
          ...spec.specific(spec.path, glb.document),
        ]),
  ];
};

const parseJsonText = (text: string): Result<Json, "layout-invalid"> => {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, code: "layout-invalid" };
  }
};

const layoutViolations = async (assetRoot: string): Promise<readonly AssetViolation[]> => {
  const bytes = await readIfPresent(join(assetRoot, ASSET_PATHS.layout));
  if (bytes === null) return [violation(ASSET_PATHS.layout, "file-missing", "file not found")];
  const parsed = parseJsonText(new TextDecoder().decode(bytes));
  const layout = parsed.ok ? parseRoomLayout(parsed.value) : parsed;
  return layout.ok ? [] : [violation(ASSET_PATHS.layout, "layout-invalid", layout.code)];
};

export const validateAssets = async (assetRoot: string): Promise<readonly AssetViolation[]> => {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  const entries = await Promise.all(GLB_SPECS.map((spec) => loadGlb(io, assetRoot, spec)));
  const documentOf = (path: string): Document | null => entries.find(({ spec }) => spec.path === path)?.glb?.document ?? null;
  const chair = documentOf(ASSET_PATHS.chair);
  const character = documentOf(ASSET_PATHS.character);
  return [
    ...entries.flatMap(entryViolations),
    ...(chair === null || character === null ? [] : pairedClipViolations(chair, character)),
    ...(await layoutViolations(assetRoot)),
  ];
};

const main = async (): Promise<void> => {
  const { positionals } = parseArgs({ args: process.argv.slice(2), allowPositionals: true });
  const [assetRoot] = positionals;
  if (assetRoot === undefined) {
    console.error("usage: bun scripts/validate-assets.ts <assetRoot>");
    process.exit(2);
  }
  const violations = await validateAssets(assetRoot);
  for (const { file, kind, detail } of violations) console.error(`${file} ${kind} ${detail}`);
  process.exit(violations.length === 0 ? 0 : 1);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
