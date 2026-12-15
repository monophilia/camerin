import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const scriptPath = fileURLToPath(new URL("../../scripts/check-bundle.ts", import.meta.url));

const tempDirs: string[] = [];

const makeDir = (files: Readonly<Record<string, string>>): string => {
  const dir = mkdtempSync(join(tmpdir(), "check-bundle-"));
  tempDirs.push(dir);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
};

const sourceMap = (sources: readonly string[]): string =>
  JSON.stringify({ version: 3, file: "index.js", sources, mappings: "" });

const run = (dir: string) => {
  const result = spawnSync("bun", [scriptPath, "--dir", dir], { encoding: "utf8" });
  return { exitCode: result.status, output: `${result.stdout}${result.stderr}` };
};

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe("バンドルに入れない部品の検査", () => {
  it("ts-bundle-clean: sources に入れない部品が無いソースマップは exit 0", () => {
    const cleanDir = makeDir({
      "index.js": "console.log(1);",
      "index.js.map": sourceMap(["../../src/renderer/app/main.ts"]),
      "assets/vendor.js.map": sourceMap([
        "../../../node_modules/.pnpm/@babylonjs+core@9.39.0/node_modules/@babylonjs/core/Meshes/mesh.js",
        "../../../src/renderer/hud/forecast.ts",
      ]),
    });

    expect(run(cleanDir).exitCode).toBe(0);
  });

  it("ts-bundle-forbidden: sources に meshBuilder を含むソースマップは exit 1 でそのパスを出し、ソースマップが無いフォルダも exit 1", () => {
    const builderPath =
      "../../../node_modules/.pnpm/@babylonjs+core@9.39.0/node_modules/@babylonjs/core/Meshes/meshBuilder.js";
    const builderDir = makeDir({
      "assets/index.js": "console.log(1);",
      "assets/index.js.map": sourceMap(["../../../src/renderer/app/main.ts", builderPath]),
    });
    const noMapDir = makeDir({ "assets/index.js": "console.log(1);" });

    expect([run(builderDir).exitCode, run(noMapDir).exitCode]).toEqual([1, 1]);
    expect(run(builderDir).output).toContain(builderPath);
  });
});
