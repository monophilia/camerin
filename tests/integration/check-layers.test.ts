import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const scriptPath = fileURLToPath(new URL("../../scripts/check-layers.ts", import.meta.url));

const tempRoots: string[] = [];

const makeRoot = (files: Readonly<Record<string, readonly string[]>>): string => {
  const root = mkdtempSync(join(tmpdir(), "check-layers-"));
  tempRoots.push(root);
  for (const [path, lines] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), `${lines.join("\n")}\n`);
  }
  return root;
};

const run = (root: string) => {
  const result = spawnSync("bun", [scriptPath, "--root", root], { encoding: "utf8" });
  return { exitCode: result.status, output: `${result.stdout}${result.stderr}` };
};

afterAll(() => {
  for (const root of tempRoots) rmSync(root, { recursive: true, force: true });
});

describe("層の向きと import の検査", () => {
  it("ts-layers-ok: 読んでよい向きだけの import を持つフォルダは exit 0", () => {
    const okRoot = makeRoot({
      "src/contract/types.ts": ["export const CONTRACT = 1;"],
      "src/shared/clock.ts": ['import { CONTRACT } from "../contract/types";', "export const clock = CONTRACT;"],
      "src/main/services/store.ts": [
        'import type { CONTRACT } from "../../contract/types";',
        "import {",
        "  clock,",
        "} from '../../shared/clock';",
        'import "../../shared/clock";',
        'export { clock as storeClock } from "../../shared/clock";',
      ],
      "src/main/adapters/file.ts": [
        'import { readFileSync } from "node:fs";',
        'import { join } from "path";',
        'import { z } from "zod";',
        'import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";',
        'import { app } from "electron";',
        'import { clock } from "../../shared/clock";',
      ],
      "src/renderer/shared/babylon/mesh.ts": ['import { Mesh } from "@babylonjs/core/Meshes/mesh";'],
      "src/renderer/scene/room.ts": [
        'import { Mesh } from "@babylonjs/core/Meshes/mesh";',
        'import { GLTFFileLoader } from "@babylonjs/loaders/glTF";',
        'import { mesh } from "../shared/babylon/mesh";',
      ],
      "scripts/other.ts": ["export const other = 1;"],
      "scripts/tool.ts": [
        'import { clock } from "../src/shared/clock";',
        'import { readFileSync } from "node:fs";',
        'import { Document } from "@gltf-transform/core";',
        'import { other } from "./other";',
      ],
    });

    expect(run(okRoot).exitCode).toBe(0);
  });

  it("ts-layers-direction: main.services から main.adapters を import するファイルがあると exit 1 で、その行を出す", () => {
    const badRoot = makeRoot({
      "src/main/adapters/gateway.ts": ["export const gateway = 1;"],
      "src/main/services/store.ts": ["const first = 1;", 'import { gateway } from "../adapters/gateway";'],
    });

    const result = run(badRoot);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("src/main/services/store.ts:2");
  });

  it("ts-layers-import-type: import type だけの違反も exit 1 になる", () => {
    const typeOnlyRoot = makeRoot({
      "src/main/adapters/gateway.ts": ["export type Gateway = { readonly id: string };"],
      "src/main/services/store.ts": ['import type { Gateway } from "../adapters/gateway";'],
    });

    const result = run(typeOnlyRoot);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("src/main/services/store.ts:1");
  });

  it("ts-layers-forbidden: @babylonjs/core の根と MeshBuilder の import は exit 1 になる", () => {
    const barrelRoot = makeRoot({
      "src/renderer/scene/room.ts": [
        'import { Mesh } from "@babylonjs/core";',
        'import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";',
        'import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";',
      ],
    });

    const result = run(barrelRoot);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("src/renderer/scene/room.ts:1");
    expect(result.output).toContain("src/renderer/scene/room.ts:2");
    expect(result.output).toContain("src/renderer/scene/room.ts:3");
  });

  it("g-layers: どの層にも当たらない src/ の .ts ファイルは exit 1", () => {
    const looseRoot = makeRoot({
      "src/loose.ts": ["export const loose = 1;"],
    });

    const result = run(looseRoot);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("src/loose.ts");
  });

  it("g-layers: 層ごとの外部ライブラリに無い import は exit 1", () => {
    const externalRoot = makeRoot({
      "src/shared/clock.ts": ['import { z } from "zod";', 'import { readFileSync } from "node:fs";'],
      "scripts/tool.ts": ['import { app } from "electron";', 'import { Database } from "bun:sqlite";'],
    });

    const result = run(externalRoot);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("src/shared/clock.ts:1");
    expect(result.output).toContain("src/shared/clock.ts:2");
    expect(result.output).toContain("scripts/tool.ts:1");
    expect(result.output).toContain("scripts/tool.ts:2");
  });

  it.each([
    { name: "存在しない --root", target: () => join(makeRoot({}), "missing") },
    { name: ".ts ファイルが 1 つも無い --root", target: () => makeRoot({ "README.md": ["# readme"] }) },
  ])("g-layers: $name は理由を出して exit 1", ({ target }) => {
    const result = run(target());

    expect(result.exitCode).toBe(1);
    expect(result.output).not.toBe("");
  });
});
