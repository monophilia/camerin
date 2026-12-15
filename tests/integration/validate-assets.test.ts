import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { readImageHeader } from "../../scripts/image-header";
import { validateAssets } from "../../scripts/validate-assets";
import { ASSET_PATHS } from "../../src/contract/types";
import type { AssetViolation, Json, RigManifest, RigPartSpec } from "../../src/contract/types";
import { parseVoiceManifest } from "../../src/shared/guards/voice";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const scriptPath = join(repoRoot, "scripts/validate-assets.ts");
const bundledAssets = join(repoRoot, "assets");

const tempRoots: string[] = [];

const makeTempDir = (): string => {
  const directory = mkdtempSync(join(tmpdir(), "validate-assets-"));
  tempRoots.push(directory);
  return directory;
};

const copyAssets = (): string => {
  const root = makeTempDir();
  cpSync(join(bundledAssets, "rig"), join(root, "rig"), { recursive: true });
  return root;
};

const partFile = (root: string, id: string): string => join(root, `${ASSET_PATHS.partsDir}${id}.png`);

const editRig = (root: string, edit: (parts: readonly RigPartSpec[]) => readonly RigPartSpec[]): string => {
  const rig: RigManifest = JSON.parse(readFileSync(join(root, ASSET_PATHS.rig), "utf8"));
  writeFileSync(join(root, ASSET_PATHS.rig), JSON.stringify({ ...rig, parts: edit(rig.parts) }));
  return root;
};

const kindsOf = async (roots: readonly string[]): Promise<readonly AssetViolation["kind"][]> =>
  (await Promise.all(roots.map((root) => validateAssets(root)))).flat().map(({ kind }) => kind);

const runCli = (args: readonly string[]) => {
  const result = spawnSync("bun", [scriptPath, ...args], { encoding: "utf8" });
  return { exitCode: result.status, output: `${result.stdout}${result.stderr}` };
};

const u16 = (value: number): readonly number[] => [value >> 8, value & 0xff];

const u32 = (value: number): readonly number[] => [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];

const pngBytes = (width: number, height: number, bitDepth: number, colorType: number): Uint8Array =>
  Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...u32(13), 0x49, 0x48, 0x44, 0x52,
    ...u32(width), ...u32(height), bitDepth, colorType, 0, 0, 0,
    0, 0, 0, 0,
  ]);

const jpegBytes = (width: number, height: number, startOfFrame: number): Uint8Array =>
  Uint8Array.from([
    0xff, 0xd8,
    0xff, 0xe0, ...u16(16), 0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0,
    0xff, startOfFrame, ...u16(17), 8, ...u16(height), ...u16(width), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1,
  ]);

afterAll(() => {
  for (const directory of tempRoots) rmSync(directory, { recursive: true, force: true });
});

describe("画像のヘッダーの読み取り", () => {
  it("ti-image-header: PNG と JPEG のヘッダーから、形式・幅・高さ・カラータイプを読む", () => {
    const png = readImageHeader(pngBytes(4, 2, 8, 6));
    const jpeg = readImageHeader(jpegBytes(8, 6, 0xc0));

    expect([png, jpeg]).toEqual([
      { kind: "png", width: 4, height: 2, bitDepth: 8, colorType: 6 },
      { kind: "jpeg", width: 8, height: 6 },
    ]);
    expect([0xc1, 0xc2].map((startOfFrame) => readImageHeader(jpegBytes(8, 6, startOfFrame)))).toEqual([
      { kind: "jpeg", width: 8, height: 6 },
      { kind: "jpeg", width: 8, height: 6 },
    ]);
  });

  it("ti-image-header-broken: PNG でも JPEG でもないバイト列と、途中で終わるバイト列は null", () => {
    const text = new TextEncoder().encode("not an image");
    const truncated = pngBytes(4, 2, 8, 6).slice(0, 20);

    expect([readImageHeader(text), readImageHeader(truncated)]).toEqual([null, null]);
    expect(readImageHeader(jpegBytes(8, 6, 0xc0).slice(0, 25))).toBeNull();
  });
});

describe("アセット契約の検査", () => {
  it("ti-assets-ok: 違反の無いアセットの根（リポジトリの assets/）で、CLI は exit 0 で終わる", async () => {
    const { exitCode } = runCli([bundledAssets]);

    expect(exitCode).toBe(0);
    expect(await validateAssets(bundledAssets)).toEqual([]);
  });

  it("ti-assets-missing: パーツの PNG を 1 枚消した写しは file-missing、掴み手の PNG を消した写しも file-missing", async () => {
    const partMissing = copyAssets();
    const handMissing = copyAssets();
    rmSync(partFile(partMissing, "face_base"));
    rmSync(partFile(handMissing, "peek_hand_R"));

    const kinds = await kindsOf([partMissing, handMissing]);

    expect(kinds).toEqual(["file-missing", "file-missing"]);
  });

  it("ti-assets-parts: parts から 1 件を除いた rig.json は part-missing、知らない id を足すと part-unexpected、id を重ねると part-id-duplicated", async () => {
    const removed = editRig(copyAssets(), (parts) => parts.filter(({ id }) => id !== "nose"));
    const added = editRig(copyAssets(), (parts) => parts.flatMap((part) => (part.id === "nose" ? [part, { ...part, id: "extra_part" }] : [part])));
    const doubled = editRig(copyAssets(), (parts) => parts.flatMap((part) => (part.id === "nose" ? [part, part] : [part])));

    const kinds = await kindsOf([removed, added, doubled]);

    expect(kinds).toEqual(["part-missing", "part-unexpected", "part-id-duplicated"]);
  });

  it("ti-assets-clip: clipBy が存在しない id を指す rig.json は clip-target-missing、meshCols が 0 の定義は mesh-out-of-range", async () => {
    const danglingClip = editRig(copyAssets(), (parts) =>
      parts.map((part) => (part.id === "neck_shadow" ? { ...part, clipBy: "no_such_part" } : part)),
    );
    const emptyMesh = editRig(copyAssets(), (parts) => parts.map((part) => (part.id === "nose" ? { ...part, meshCols: 0 } : part)));

    const kinds = await kindsOf([danglingClip, emptyMesh]);

    expect(kinds).toEqual(["clip-target-missing", "mesh-out-of-range"]);
  });

  it("ti-assets-image: PNG でないファイルを .png として置くと image-not-png-rgba、背景が JPEG でないと background-invalid", async () => {
    const notPng = copyAssets();
    const pngBackground = copyAssets();
    writeFileSync(partFile(notPng, "nose"), "this is not a png");
    writeFileSync(join(pngBackground, ASSET_PATHS.roomBackground), readFileSync(partFile(pngBackground, "nose")));

    const kinds = await kindsOf([notPng, pngBackground]);

    expect(kinds).toEqual(["image-not-png-rgba", "background-invalid"]);
  });

  it("ti-assets-cli-exit: CLI は、違反が在れば exit 1、根が無ければ exit 2", async () => {
    const broken = copyAssets();
    rmSync(partFile(broken, "face_base"));
    const violations = await validateAssets(broken);

    const brokenRun = runCli([broken]);
    const missingRootRun = runCli([join(makeTempDir(), "missing")]);
    const noArgumentRun = runCli([]);

    expect([brokenRun.exitCode, missingRootRun.exitCode]).toEqual([1, 2]);
    expect(noArgumentRun.exitCode).toBe(2);
    expect(violations.length).toBe(1);
    expect(brokenRun.output.split("\n")).toEqual(expect.arrayContaining(violations.map(({ file, kind, detail }) => `${file} ${kind} ${detail}`)));
  });

  it("ts-assets-committed: assets/voice/manifest.json は VoiceManifest の形", () => {
    const manifestJson: Json = JSON.parse(readFileSync(join(bundledAssets, ASSET_PATHS.voiceManifest), "utf8"));

    expect(parseVoiceManifest(manifestJson)).not.toBeNull();
  });
});
