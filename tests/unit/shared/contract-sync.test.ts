import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const copyPath = fileURLToPath(new URL("../../../src/contract/types.ts", import.meta.url));

const gitCommonDir = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
  cwd: dirname(fileURLToPath(import.meta.url)),
  encoding: "utf8",
}).trim();

const originalPath = join(dirname(gitCommonDir), "contracts", "20261216", "character-room-data-driven-rig", "types.ts");

describe("契約の写し", () => {
  it.skipIf(!existsSync(originalPath))("ts-contract-sync: src/contract/types.ts は本体の作業ツリーの契約の正本と一字一句同じ", () => {
    expect(readFileSync(copyPath, "utf8")).toBe(readFileSync(originalPath, "utf8"));
  });
});
