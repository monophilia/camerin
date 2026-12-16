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
  const output = `${result.stdout}${result.stderr}`;
  return { exitCode: result.status, output, violations: output.split("\n").filter((line) => line !== "") };
};

const isForbiddenMatch = (violation: string): boolean => violation.includes("FORBIDDEN_IMPORTS");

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
      "scripts/other.ts": ["export const other = 1;"],
      "scripts/tool.ts": [
        'import { clock } from "../src/shared/clock";',
        'import { readFileSync } from "node:fs";',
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

  it("ti-layers-rig: renderer.rig のファイルは contract・shared・renderer.rig を読めて、renderer.app は renderer.rig を読める", () => {
    const rigRoot = makeRoot({
      "src/contract/types.ts": ["export const CONTRACT = 1;"],
      "src/shared/clock.ts": ['import { CONTRACT } from "../contract/types";', "export const clock = CONTRACT;"],
      "src/renderer/rig/mesh.ts": ["export const mesh = 1;"],
      "src/renderer/rig/draw.ts": [
        'import { CONTRACT } from "../../contract/types";',
        'import { clock } from "../../shared/clock";',
        'import { mesh } from "./mesh";',
      ],
      "src/renderer/app/entry.ts": ['import { mesh } from "../rig/mesh";'],
    });

    const result = run(rigRoot);

    expect(result.violations).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it("ti-layers-rig-up: renderer.rig のファイルが renderer.hud か renderer.app を読むと違反になる", () => {
    const upRoot = makeRoot({
      "src/renderer/hud/panel.ts": ["export const panel = 1;"],
      "src/renderer/app/entry.ts": ["export const entry = 1;"],
      "src/renderer/rig/draw.ts": ['import { panel } from "../hud/panel";', 'import { entry } from "../app/entry";'],
    });

    const result = run(upRoot);

    expect(result.violations.length).toBe(2);
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("src/renderer/rig/draw.ts:1");
    expect(result.output).toContain("src/renderer/rig/draw.ts:2");
  });

  it("ti-layers-forbidden: three・pixi.js・@babylonjs/core/…・@gltf-transform/core の import は、どの層でも違反になる", () => {
    const forbiddenRoot = makeRoot({
      "scripts/tool.ts": ['import { Document } from "@gltf-transform/core";'],
      "src/renderer/rig/draw.ts": ['import * as THREE from "three";'],
      "src/renderer/app/entry.ts": ['import { Application } from "pixi.js";'],
      "src/main/adapters/gateway.ts": ['import { Mesh } from "@babylonjs/core/Meshes/mesh";'],
    });

    const result = run(forbiddenRoot);

    expect(result.violations.length).toBe(4);
    expect(result.violations.filter(isForbiddenMatch).length).toBe(4);
    expect(result.exitCode).toBe(1);
  });

  it("ti-layers-forbidden-prefix: 禁じる名前で始まるだけの別のパッケージ（threshold-lib、ogl-utils）は、禁止の一致にならない", () => {
    const prefixRoot = makeRoot({
      "scripts/tool.ts": ['import { chunk } from "threshold-lib";', 'import { util } from "ogl-utils";'],
    });

    const result = run(prefixRoot);

    const forbiddenMatches = result.violations.filter(isForbiddenMatch);
    expect(forbiddenMatches).toEqual([]);
    expect(result.exitCode).toBe(1);
  });

  it("ti-layers-removed-dir: src/renderer/scene/ と src/renderer/navigation/ に置いたファイルは、表に無いフォルダとして違反になる", () => {
    const removedRoot = makeRoot({
      "src/renderer/scene/room.ts": ["export const room = 1;"],
      "src/renderer/navigation/path.ts": ["export const path = 1;"],
    });

    const result = run(removedRoot);

    expect(result.violations.length).toBe(2);
    expect(result.output).toContain("src/renderer/scene/room.ts");
    expect(result.output).toContain("src/renderer/navigation/path.ts");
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

  it("tl-type-only: renderer.bridge は main.http を import type で読めて、値の import は「型だけ読める」を出して exit 1", () => {
    const base = { "src/main/http/y.ts": ["export type A = { readonly id: string };"] };
    const typeOnlyRun = run(
      makeRoot({ ...base, "src/renderer/bridge/x.ts": ['import type { A } from "../../main/http/y";'] }),
    );
    const valueRun = run(makeRoot({ ...base, "src/renderer/bridge/x.ts": ['import { A } from "../../main/http/y";'] }));

    expect(typeOnlyRun.exitCode).toBe(0);
    expect(valueRun.exitCode).toBe(1);
    expect(valueRun.output).toContain("src/renderer/bridge/x.ts:1");
    expect(valueRun.output).toContain("型だけ読める");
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
