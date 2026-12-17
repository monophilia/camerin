import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const scriptPath = fileURLToPath(new URL("../../scripts/check-bundle.ts", import.meta.url));
const srcPath = fileURLToPath(new URL("../../src", import.meta.url));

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

const runScript = (script: string, args: readonly string[]) => {
  const result = spawnSync("bun", [script, ...args], { encoding: "utf8" });
  const output = `${result.stdout}${result.stderr}`;
  return { exitCode: result.status, output, lines: output.split("\n").filter((line) => line !== "") };
};

const run = (dir: string) => runScript(scriptPath, ["--dir", dir]);

const makeProject = (files: Readonly<Record<string, string>>): string => {
  const root = makeDir(files);
  mkdirSync(join(root, "scripts"));
  copyFileSync(scriptPath, join(root, "scripts", "check-bundle.ts"));
  symlinkSync(srcPath, join(root, "src"));
  return root;
};

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe("バンドルに入れない部品の検査", () => {
  it("ti-bundle-clean: 禁じるパッケージを含まない束は違反 0 件", () => {
    const cleanDir = makeDir({
      "index.js": "console.log(1);",
      "index.js.map": sourceMap(["../../src/renderer/app/main.ts"]),
      "assets/vendor.js.map": sourceMap([
        "../../../src/renderer/rig/mesh.ts",
        "../../../node_modules/ogl-utils/index.js",
        "../../../node_modules/.pnpm/threshold-lib@1.0.0/node_modules/threshold-lib/index.js",
      ]),
    });

    const result = run(cleanDir);

    expect(result.lines).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it("ti-bundle-forbidden: 束のソースに node_modules/three か node_modules/@babylonjs/core が在ると違反になる", () => {
    const threePath = "../../../node_modules/.pnpm/three@0.180.0/node_modules/three/build/three.module.js";
    const babylonPath =
      "../../../node_modules/.pnpm/@babylonjs+core@9.39.0/node_modules/@babylonjs/core/Meshes/mesh.js";
    const forbiddenDir = makeDir({
      "assets/index.js": "console.log(1);",
      "assets/index.js.map": sourceMap(["../../../src/renderer/app/main.ts", threePath, babylonPath]),
    });

    const result = run(forbiddenDir);

    expect(result.lines.length).toBe(2);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain(threePath);
    expect(result.output).toContain(babylonPath);
  });

  it("ts-bundle-no-map: ソースマップが無いフォルダは exit 1", () => {
    const noMapDir = makeDir({ "assets/index.js": "console.log(1);" });

    expect(run(noMapDir).exitCode).toBe(1);
  });

  it("ts-bundle-default-dir: --dir を省くと、vite の出力の dist/renderer を検査する", () => {
    const root = makeProject({
      "dist/renderer/bundle/index.js": "console.log(1);",
      "dist/renderer/bundle/index.js.map": sourceMap(["../../../src/renderer/app/main.ts"]),
    });

    const result = runScript(join(root, "scripts", "check-bundle.ts"), []);

    expect(result.lines).toEqual([]);
    expect(result.exitCode).toBe(0);
  });
});
