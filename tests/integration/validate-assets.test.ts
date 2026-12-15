import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { validateAssets } from "../../scripts/validate-assets";
import { ASSET_PATHS, DEFAULT_ROOM_LAYOUT } from "../../src/contract/types";
import { isVoiceManifest, parseRoomLayout } from "../../src/shared/guards/layout";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const scriptPath = join(repoRoot, "scripts/validate-assets.ts");
const plain = join(repoRoot, "tests/fixtures/assets");
const meshopt = join(repoRoot, "tests/fixtures/assets-meshopt");
const broken = join(repoRoot, "tests/fixtures/assets-broken");

const tempRoots: string[] = [];

const makeEmptyDir = (): string => {
  const directory = mkdtempSync(join(tmpdir(), "validate-assets-"));
  tempRoots.push(directory);
  return directory;
};

afterAll(() => {
  for (const directory of tempRoots) rmSync(directory, { recursive: true, force: true });
});

describe("アセット契約の検査", () => {
  it("ts-assets-fixture-ok: テスト用アセット（圧縮なし・Meshopt）は違反 0 件", async () => {
    expect([await validateAssets(plain), await validateAssets(meshopt)]).toEqual([[], []]);
  });

  it("ts-assets-violation: greet のクリップを欠いたキャラクターは clip-missing になり、CLI は exit 1 で「file kind detail」を出す", async () => {
    const violations = await validateAssets(broken);

    const result = spawnSync("bun", [scriptPath, broken], { encoding: "utf8" });

    expect(violations.map(({ file, kind }) => ({ file, kind }))).toEqual([{ file: ASSET_PATHS.character, kind: "clip-missing" }]);
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`.split("\n")).toEqual(
      expect.arrayContaining(violations.map(({ file, kind, detail }) => `${file} ${kind} ${detail}`)),
    );
  });

  it("ts-assets-missing-file: GLB が無いフォルダは file-missing になる", async () => {
    const violations = await validateAssets(makeEmptyDir());

    expect(violations.filter(({ kind }) => kind === "file-missing").map(({ file }) => file)).toEqual(
      expect.arrayContaining([ASSET_PATHS.character, ASSET_PATHS.room, ASSET_PATHS.chair, ASSET_PATHS.desk]),
    );
  });

  it("ts-assets-committed: assets/layout/room-layout.json は DEFAULT_ROOM_LAYOUT と同じ内容で、assets/voice/manifest.json は VoiceManifest の形", () => {
    const layoutJson = JSON.parse(readFileSync(join(repoRoot, "assets", ASSET_PATHS.layout), "utf8"));
    const manifestJson = JSON.parse(readFileSync(join(repoRoot, "assets", ASSET_PATHS.voiceManifest), "utf8"));

    expect([parseRoomLayout(layoutJson), isVoiceManifest(manifestJson)]).toEqual([{ ok: true, value: DEFAULT_ROOM_LAYOUT }, true]);
  });
});
