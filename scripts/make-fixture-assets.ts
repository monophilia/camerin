import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import type { Buffer as GltfBuffer, Material, Node, Primitive, vec3, vec4 } from "@gltf-transform/core";
import { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMaterialsUnlit } from "@gltf-transform/extensions";
import { MeshoptEncoder } from "meshoptimizer";
import {
  ASSET_EXTENSIONS,
  ASSET_PATHS,
  CHAIR_ASSET,
  CHARACTER_ASSET,
  CHARACTER_CLIPS,
  DEFAULT_ROOM_LAYOUT,
  DESK_ASSET,
  NAVIGATION,
  PEEK_GEOMETRY,
  ROOM_ASSET,
  SIT_GEOMETRY,
  VISEMES,
} from "../src/contract/types";
import type { CharacterClip, VoiceManifest } from "../src/contract/types";

type RequiredBone = (typeof CHARACTER_ASSET.requiredBones)[number];
type ChairClip = keyof typeof CHAIR_ASSET.clips;
type Box = { readonly min: vec3; readonly max: vec3 };
type Part = { readonly name: string; readonly box: Box };
type Track = { readonly node: Node; readonly path: "translation" | "rotation"; readonly keys: readonly (readonly number[])[] };
type BoneNode = { readonly bone: RequiredBone; readonly node: Node };
type BoneTree = { readonly node: Node; readonly flat: readonly BoneNode[] };
type ClipSpec = { readonly name: CharacterClip; readonly hips?: readonly vec3[]; readonly head?: readonly vec3[] };
type AssetFile = { readonly path: string; readonly document: Document };

const BOX_VERTEX_COUNT = 8;
const BOX_TRIANGLES = [0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3];

const BODY_BOX: Box = { min: [-0.25, 0, -0.15], max: [0.25, 1.6, 0.15] };
const FACE_BOX: Box = { min: [-0.1, 1.4, -0.1], max: [0.1, 1.6, 0.1] };
const CHAIR_BOX: Box = { min: [-0.25, 0, -0.25], max: [0.25, SIT_GEOMETRY.seatHeightM, 0.25] };
const DESK_BOX: Box = { min: [-0.75, 0, -0.35], max: [0.75, 0.7, 0.35] };
const WALL_HEIGHT_M = 2.5;
const WALL_THICKNESS_M = 0.05;

const BONES: Readonly<Record<RequiredBone, { readonly parent: RequiredBone | null; readonly offset: vec3 }>> = {
  Hips: { parent: null, offset: [0, 0.9, 0] },
  Spine: { parent: "Hips", offset: [0, 0.15, 0] },
  Chest: { parent: "Spine", offset: [0, 0.15, 0] },
  Neck: { parent: "Chest", offset: [0, 0.15, 0] },
  Head: { parent: "Neck", offset: [0, 0.1, 0] },
  LeftUpperArm: { parent: "Chest", offset: [0.2, 0, 0] },
  LeftLowerArm: { parent: "LeftUpperArm", offset: [0, -0.3, 0] },
  LeftHand: { parent: "LeftLowerArm", offset: [0, -0.25, 0] },
  RightUpperArm: { parent: "Chest", offset: [-0.2, 0, 0] },
  RightLowerArm: { parent: "RightUpperArm", offset: [0, -0.3, 0] },
  RightHand: { parent: "RightLowerArm", offset: [0, -0.25, 0] },
  LeftUpperLeg: { parent: "Hips", offset: [0.1, -0.05, 0] },
  LeftLowerLeg: { parent: "LeftUpperLeg", offset: [0, -0.4, 0] },
  LeftFoot: { parent: "LeftLowerLeg", offset: [0, -0.4, 0] },
  RightUpperLeg: { parent: "Hips", offset: [-0.1, -0.05, 0] },
  RightLowerLeg: { parent: "RightUpperLeg", offset: [0, -0.4, 0] },
  RightFoot: { parent: "RightLowerLeg", offset: [0, -0.4, 0] },
};

const STAND: vec3 = BONES.Hips.offset;
const SEATED: vec3 = [0, SIT_GEOMETRY.seatHeightM, -SIT_GEOMETRY.seatBackOffsetM];
const FLOORED: vec3 = [0, 0.15, -1.1];

const bob = (base: vec3, amplitude: number): readonly vec3[] => [base, [base[0], base[1] + amplitude, base[2]], base];

const peekLean = (clip: "peek_left" | "peek_right"): readonly vec3[] => {
  const sign = PEEK_GEOMETRY.leanToward[clip] === "+X" ? 1 : -1;
  const [x, y, z] = BONES.Head.offset;
  return [BONES.Head.offset, [x + sign * PEEK_GEOMETRY.headLeanM, y, z], BONES.Head.offset];
};

const CHARACTER_CLIP_SPECS: readonly ClipSpec[] = [
  { name: "idle", hips: bob(STAND, 0.01) },
  { name: "walk", hips: bob(STAND, 0.03) },
  { name: "run", hips: bob(STAND, 0.05) },
  { name: "talk_idle", hips: bob(STAND, 0.01) },
  { name: "sit_idle", hips: [SEATED, SEATED] },
  { name: "greet", hips: bob(STAND, 0.02) },
  { name: "peek_left", head: peekLean("peek_left") },
  { name: "peek_right", head: peekLean("peek_right") },
  { name: "sit_down", hips: [STAND, SEATED] },
  { name: "stand_up", hips: [SEATED, STAND] },
  { name: "sit_lean_fall", hips: [SEATED, FLOORED] },
  { name: "get_up", hips: [FLOORED, STAND] },
];

const CHAIR_CLIP_SPECS: readonly { readonly name: ChairClip; readonly falling: boolean }[] = [
  { name: "lean_fall", falling: true },
  { name: "restore", falling: false },
];

const UPRIGHT_ROTATION: vec4 = [0, 0, 0, 1];
const FALLEN_ROTATION: vec4 = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2];
const UPRIGHT_TRANSLATION: vec3 = [0, 0, 0];
const FALLEN_TRANSLATION: vec3 = [0, CHAIR_BOX.max[2], 0];

const clipDurationSec = (clip: CharacterClip): number => (CHARACTER_CLIPS[clip].minSec + CHARACTER_CLIPS[clip].maxSec) / 2;

const repeat = (count: number, values: readonly number[]): number[] => Array.from({ length: count }, () => values).flat();

const float32Accessor = (document: Document, buffer: GltfBuffer, type: "SCALAR" | "VEC3" | "VEC4" | "MAT4", values: readonly number[]) =>
  document.createAccessor().setType(type).setArray(new Float32Array(values)).setBuffer(buffer);

const unlitMaterial = (document: Document, color: vec4): Material =>
  document
    .createMaterial("unlit")
    .setBaseColorFactor(color)
    .setExtension(ASSET_EXTENSIONS.requiredOnEveryMaterial, document.createExtension(KHRMaterialsUnlit).createUnlit());

const CORNER_SIGNS: readonly vec3[] = Array.from({ length: BOX_VERTEX_COUNT }, (_, index): vec3 => [
  (index & 1) === 1 ? 1 : -1,
  (index & 2) === 2 ? 1 : -1,
  (index & 4) === 4 ? 1 : -1,
]);

const corners = ({ min, max }: Box): readonly vec3[] =>
  CORNER_SIGNS.map(([sx, sy, sz]): vec3 => [sx > 0 ? max[0] : min[0], sy > 0 ? max[1] : min[1], sz > 0 ? max[2] : min[2]]);

const cornerNormals: readonly number[] = CORNER_SIGNS.flatMap((signs) => signs.map((sign) => sign / Math.sqrt(3)));

const boxPrimitive = (document: Document, buffer: GltfBuffer, material: Material, box: Box): Primitive =>
  document
    .createPrimitive()
    .setAttribute("POSITION", float32Accessor(document, buffer, "VEC3", corners(box).flat()))
    .setAttribute("NORMAL", float32Accessor(document, buffer, "VEC3", cornerNormals))
    .setIndices(document.createAccessor().setType("SCALAR").setArray(new Uint16Array(BOX_TRIANGLES)).setBuffer(buffer))
    .setMaterial(material);

const skinToJoint = (document: Document, buffer: GltfBuffer, primitive: Primitive, joint: number): Primitive =>
  primitive
    .setAttribute(
      "JOINTS_0",
      document.createAccessor().setType("VEC4").setArray(new Uint16Array(repeat(BOX_VERTEX_COUNT, [joint, 0, 0, 0]))).setBuffer(buffer),
    )
    .setAttribute("WEIGHTS_0", float32Accessor(document, buffer, "VEC4", repeat(BOX_VERTEX_COUNT, [1, 0, 0, 0])));

const withMorphs = (document: Document, buffer: GltfBuffer, primitive: Primitive, names: readonly string[]): Primitive => {
  for (const name of names) {
    primitive.addTarget(
      document.createPrimitiveTarget(name).setAttribute("POSITION", float32Accessor(document, buffer, "VEC3", repeat(BOX_VERTEX_COUNT, [0, 0.01, 0]))),
    );
  }
  return primitive;
};

const frontMarker = (document: Document): Node => document.createNode("FrontMarker").setTranslation([0, 0, 1]);

const addAnimation = (document: Document, buffer: GltfBuffer, name: string, durationSec: number, tracks: readonly Track[]): void => {
  const animation = document.createAnimation(name);
  for (const { node, path, keys } of tracks) {
    const sampler = document
      .createAnimationSampler()
      .setInput(float32Accessor(document, buffer, "SCALAR", keys.map((_, index) => (durationSec * index) / (keys.length - 1))))
      .setOutput(float32Accessor(document, buffer, path === "rotation" ? "VEC4" : "VEC3", keys.flat()))
      .setInterpolation("LINEAR");
    animation.addSampler(sampler).addChannel(document.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
  }
};

const worldOffset = (bone: RequiredBone): vec3 => {
  const { parent, offset } = BONES[bone];
  if (parent === null) return offset;
  const [px, py, pz] = worldOffset(parent);
  return [px + offset[0], py + offset[1], pz + offset[2]];
};

const inverseBindMatrix = (bone: RequiredBone): readonly number[] => {
  const [x, y, z] = worldOffset(bone);
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1];
};

const buildBone = (document: Document, bone: RequiredBone): BoneTree => {
  const node = document.createNode(bone).setTranslation(BONES[bone].offset);
  const children = CHARACTER_ASSET.requiredBones.filter((candidate) => BONES[candidate].parent === bone).map((child) => buildBone(document, child));
  for (const child of children) node.addChild(child.node);
  return { node, flat: [{ bone, node }, ...children.flatMap((child) => child.flat)] };
};

const jointIndex = (tree: BoneTree, bone: RequiredBone): number => tree.flat.findIndex((entry) => entry.bone === bone);

const boneNode = (tree: BoneTree, bone: RequiredBone): Node | undefined => tree.flat.find((entry) => entry.bone === bone)?.node;

const buildCharacter = (clips: readonly ClipSpec[]): Document => {
  const document = new Document();
  const buffer = document.createBuffer();
  const material = unlitMaterial(document, [0.95, 0.8, 0.7, 1]);
  const tree = buildBone(document, "Hips");
  const skin = document.createSkin("Armature");
  for (const { node } of tree.flat) skin.addJoint(node);
  skin.setInverseBindMatrices(float32Accessor(document, buffer, "MAT4", tree.flat.flatMap(({ bone }) => inverseBindMatrix(bone))));
  const faceMorphs = [...VISEMES, CHARACTER_ASSET.blinkMorph];
  const body = document
    .createNode("BodyMesh")
    .setMesh(document.createMesh("Body").addPrimitive(skinToJoint(document, buffer, boxPrimitive(document, buffer, material, BODY_BOX), jointIndex(tree, "Hips"))))
    .setSkin(skin);
  const face = document
    .createNode("FaceMesh")
    .setMesh(
      document
        .createMesh("Face")
        .addPrimitive(withMorphs(document, buffer, skinToJoint(document, buffer, boxPrimitive(document, buffer, material, FACE_BOX), jointIndex(tree, "Head")), faceMorphs))
        .setWeights(faceMorphs.map(() => 0)),
    )
    .setSkin(skin);
  document
    .createScene("Scene")
    .addChild(document.createNode(CHARACTER_ASSET.rootNode).addChild(tree.node).addChild(body).addChild(face).addChild(frontMarker(document)));
  const hips = boneNode(tree, "Hips");
  const head = boneNode(tree, "Head");
  for (const { name, hips: hipsKeys, head: headKeys } of clips) {
    const tracks: readonly Track[] = [
      ...(hips === undefined || hipsKeys === undefined ? [] : [{ node: hips, path: "translation" as const, keys: hipsKeys }]),
      ...(head === undefined || headKeys === undefined ? [] : [{ node: head, path: "translation" as const, keys: headKeys }]),
    ];
    addAnimation(document, buffer, name, clipDurationSec(name), tracks);
  }
  return document;
};

const buildChair = (): Document => {
  const document = new Document();
  const buffer = document.createBuffer();
  const material = unlitMaterial(document, [0.6, 0.4, 0.2, 1]);
  const body = document
    .createNode("ChairBody")
    .setMesh(document.createMesh("Chair").addPrimitive(boxPrimitive(document, buffer, material, CHAIR_BOX)));
  document.createScene("Scene").addChild(document.createNode(CHAIR_ASSET.rootNode).addChild(body).addChild(frontMarker(document)));
  for (const { name, falling } of CHAIR_CLIP_SPECS) {
    const rotation = falling ? [UPRIGHT_ROTATION, FALLEN_ROTATION] : [FALLEN_ROTATION, UPRIGHT_ROTATION];
    const translation = falling ? [UPRIGHT_TRANSLATION, FALLEN_TRANSLATION] : [FALLEN_TRANSLATION, UPRIGHT_TRANSLATION];
    addAnimation(document, buffer, name, clipDurationSec(CHAIR_ASSET.clips[name]), [
      { node: body, path: "rotation", keys: rotation },
      { node: body, path: "translation", keys: translation },
    ]);
  }
  return document;
};

const buildStatic = (rootNode: string, color: vec4, parts: readonly Part[]): Document => {
  const document = new Document();
  const buffer = document.createBuffer();
  const material = unlitMaterial(document, color);
  const root = document.createNode(rootNode).addChild(frontMarker(document));
  for (const { name, box } of parts) {
    root.addChild(document.createNode(name).setMesh(document.createMesh(name).addPrimitive(boxPrimitive(document, buffer, material, box))));
  }
  document.createScene("Scene").addChild(root);
  return document;
};

const buildRoom = (): Document => {
  const { originX, originZ, cols, rows } = DEFAULT_ROOM_LAYOUT.grid;
  const worldMaxX = originX + cols * NAVIGATION.cellSizeM;
  const worldMaxZ = originZ + rows * NAVIGATION.cellSizeM;
  return buildStatic(ROOM_ASSET.rootNode, [0.9, 0.9, 0.85, 1], [
    { name: "RoomFloor", box: { min: [-worldMaxX, -WALL_THICKNESS_M, originZ], max: [-originX, 0, worldMaxZ] } },
    { name: "RoomWall", box: { min: [-worldMaxX, 0, worldMaxZ], max: [-originX, WALL_HEIGHT_M, worldMaxZ + WALL_THICKNESS_M] } },
  ]);
};

const buildAssets = (characterClips: readonly ClipSpec[]): readonly AssetFile[] => [
  { path: ASSET_PATHS.character, document: buildCharacter(characterClips) },
  { path: ASSET_PATHS.room, document: buildRoom() },
  { path: ASSET_PATHS.chair, document: buildChair() },
  { path: ASSET_PATHS.desk, document: buildStatic(DESK_ASSET.rootNode, [0.5, 0.35, 0.2, 1], [{ name: "DeskBody", box: DESK_BOX }]) },
];

const compressed = ({ path, document }: AssetFile): AssetFile => {
  document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  return { path, document };
};

const jsonText = (value: object): string => `${JSON.stringify(value, null, 2)}\n`;

const writeAt = async (path: string, content: Uint8Array | string): Promise<void> => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
};

const writeGlbs = async (io: NodeIO, directory: string, files: readonly AssetFile[]): Promise<void> => {
  for (const { path, document } of files) await writeAt(join(directory, path), await io.writeBinary(document));
};

const EMPTY_VOICE_MANIFEST: VoiceManifest = { version: 1, engine: "aivis", entries: [] };

const makeFixtureAssets = async (): Promise<void> => {
  const projectRoot = join(import.meta.dirname, "..");
  const fixtures = join(projectRoot, "tests/fixtures");
  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
  const plain = join(fixtures, "assets");
  const meshopt = join(fixtures, "assets-meshopt");
  const broken = join(fixtures, "assets-broken");
  await writeGlbs(io, plain, buildAssets(CHARACTER_CLIP_SPECS));
  await writeGlbs(io, meshopt, buildAssets(CHARACTER_CLIP_SPECS).map(compressed));
  await writeGlbs(io, broken, buildAssets(CHARACTER_CLIP_SPECS.filter((clip) => clip.name !== "greet")));
  for (const directory of [plain, meshopt, broken, join(projectRoot, "assets")]) {
    await writeAt(join(directory, ASSET_PATHS.layout), jsonText(DEFAULT_ROOM_LAYOUT));
  }
  for (const directory of [plain, meshopt]) {
    await writeAt(join(directory, ASSET_PATHS.voiceManifest), jsonText(EMPTY_VOICE_MANIFEST));
  }
  const productionManifest = join(projectRoot, "assets", ASSET_PATHS.voiceManifest);
  if (!existsSync(productionManifest)) await writeAt(productionManifest, jsonText(EMPTY_VOICE_MANIFEST));
};

await makeFixtureAssets();
