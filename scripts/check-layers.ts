import { existsSync, readdirSync, readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { join, posix, resolve } from "node:path";
import { parseArgs } from "node:util";
import { FORBIDDEN_IMPORTS } from "../src/contract/types";

interface LayerRule {
  readonly name: string;
  readonly dir: string;
  readonly mayRead: readonly string[];
  readonly externals: readonly string[];
}

interface ImportRef {
  readonly specifier: string;
  readonly line: number;
}

interface Violation {
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

const NODE_BUILTINS = "Node の組み込みモジュール";

const LAYER_RULES: readonly LayerRule[] = [
  { name: "assets", dir: "assets/", mayRead: [], externals: [] },
  { name: "contract", dir: "src/contract/", mayRead: [], externals: [] },
  {
    name: "main.adapters",
    dir: "src/main/adapters/",
    mayRead: ["contract", "main.adapters", "shared"],
    externals: ["electron", NODE_BUILTINS, "@modelcontextprotocol/sdk", "zod"],
  },
  {
    name: "main.app",
    dir: "src/main/app/",
    mayRead: ["contract", "main.adapters", "main.app", "main.ipc", "main.services", "shared"],
    externals: ["electron", NODE_BUILTINS],
  },
  {
    name: "main.ipc",
    dir: "src/main/ipc/",
    mayRead: ["contract", "main.ipc", "main.services", "shared"],
    externals: ["electron"],
  },
  {
    name: "main.services",
    dir: "src/main/services/",
    mayRead: ["contract", "main.services", "shared"],
    externals: [],
  },
  { name: "preload", dir: "src/preload/", mayRead: ["contract"], externals: ["electron"] },
  {
    name: "renderer.app",
    dir: "src/renderer/app/",
    mayRead: [
      "contract",
      "renderer.app",
      "renderer.babylon",
      "renderer.bridge",
      "renderer.character",
      "renderer.hud",
      "renderer.navigation",
      "renderer.scene",
      "renderer.speech",
      "shared",
    ],
    externals: [],
  },
  {
    name: "renderer.babylon",
    dir: "src/renderer/shared/babylon/",
    mayRead: ["contract", "renderer.babylon"],
    externals: ["@babylonjs/core"],
  },
  { name: "renderer.bridge", dir: "src/renderer/bridge/", mayRead: ["contract", "shared"], externals: [] },
  {
    name: "renderer.character",
    dir: "src/renderer/character/",
    mayRead: ["contract", "renderer.character", "renderer.navigation", "shared"],
    externals: [],
  },
  {
    name: "renderer.hud",
    dir: "src/renderer/hud/",
    mayRead: ["contract", "renderer.hud", "shared"],
    externals: [],
  },
  {
    name: "renderer.navigation",
    dir: "src/renderer/navigation/",
    mayRead: ["contract", "renderer.navigation", "shared"],
    externals: [],
  },
  {
    name: "renderer.scene",
    dir: "src/renderer/scene/",
    mayRead: ["contract", "renderer.babylon", "renderer.scene", "shared"],
    externals: ["@babylonjs/core", "@babylonjs/loaders"],
  },
  {
    name: "renderer.speech",
    dir: "src/renderer/speech/",
    mayRead: ["contract", "renderer.speech", "shared"],
    externals: [],
  },
  { name: "shared", dir: "src/shared/", mayRead: ["contract", "shared"], externals: [] },
  {
    name: "tooling",
    dir: "scripts/",
    mayRead: ["contract", "shared", "tooling"],
    externals: [
      "@gltf-transform/core",
      "@gltf-transform/extensions",
      "@gltf-transform/functions",
      "meshoptimizer",
      NODE_BUILTINS,
    ],
  },
];

const DEEP_IMPORT_ONLY = "@babylonjs/core";

const NODE_BUILTIN_NAMES = builtinModules.filter((name) => name !== "bun" && !name.startsWith("bun:"));

const IMPORT_PATTERNS = [/\bfrom\s+(["'])([^"'\n]+)\1/g, /^[ \t]*import\s+(["'])([^"'\n]+)\1/gm];

const ruleOf = (path: string): LayerRule | undefined =>
  LAYER_RULES.filter((rule) => `${path}/`.startsWith(rule.dir)).toSorted((a, b) => b.dir.length - a.dir.length)[0];

const packageName = (specifier: string): string =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

const isNodeBuiltin = (specifier: string): boolean =>
  specifier.startsWith("node:") || NODE_BUILTIN_NAMES.includes(specifier);

const isForbidden = (specifier: string): boolean =>
  FORBIDDEN_IMPORTS.some(
    (forbidden) => specifier === forbidden || (forbidden !== DEEP_IMPORT_ONLY && specifier.startsWith(forbidden)),
  );

const isAllowedExternal = (specifier: string, externals: readonly string[]): boolean =>
  externals.some((external) =>
    external === NODE_BUILTINS ? isNodeBuiltin(specifier) : packageName(specifier) === external,
  );

const findImports = (source: string): readonly ImportRef[] =>
  IMPORT_PATTERNS.flatMap((pattern) =>
    [...source.matchAll(pattern)].flatMap((match) => {
      const specifier = match[2];
      return specifier === undefined
        ? []
        : [{ specifier, line: source.slice(0, match.index).split("\n").length }];
    }),
  );

const relativeMessage = (file: string, rule: LayerRule, specifier: string): string | undefined => {
  const targetRule = ruleOf(posix.join(posix.dirname(file), specifier));
  if (targetRule === undefined) return `${specifier}: どの層にも当たらない`;
  return rule.mayRead.includes(targetRule.name)
    ? undefined
    : `${specifier}: ${rule.name} は ${targetRule.name} を読めない`;
};

const externalMessage = (rule: LayerRule, specifier: string): string | undefined => {
  if (isForbidden(specifier)) return `${specifier}: FORBIDDEN_IMPORTS に当たる`;
  return isAllowedExternal(specifier, rule.externals)
    ? undefined
    : `${specifier}: ${rule.name} の外部ライブラリに無い`;
};

const importMessage = (file: string, rule: LayerRule, specifier: string): string | undefined =>
  specifier.startsWith(".") ? relativeMessage(file, rule, specifier) : externalMessage(rule, specifier);

const checkFile = (root: string, file: string): readonly Violation[] => {
  const rule = ruleOf(file);
  if (rule === undefined) return [{ file, line: 1, message: "どの層のディレクトリにも当たらない" }];
  return findImports(readFileSync(join(root, file), "utf8")).flatMap(({ specifier, line }) => {
    const message = importMessage(file, rule, specifier);
    return message === undefined ? [] : [{ file, line, message }];
  });
};

const listTsFiles = (root: string): readonly string[] =>
  ["src", "scripts"].flatMap((top) =>
    existsSync(join(root, top))
      ? readdirSync(join(root, top), { recursive: true, encoding: "utf8" })
          .filter((entry) => entry.endsWith(".ts"))
          .map((entry) => posix.join(top, entry))
      : [],
  );

const emptyRootViolation = (root: string): Violation => ({
  file: root,
  line: 1,
  message: existsSync(root) ? "src/ と scripts/ に検査する .ts ファイルが無い" : "--root が存在しない",
});

const checkLayers = (root: string): readonly Violation[] => {
  const files = listTsFiles(root);
  return files.length === 0 ? [emptyRootViolation(root)] : files.flatMap((file) => checkFile(root, file));
};

const { values } = parseArgs({ args: process.argv.slice(2), options: { root: { type: "string" } } });
const violations = checkLayers(resolve(values.root ?? join(import.meta.dirname, "..")));
for (const { file, line, message } of violations) console.error(`${file}:${line}: ${message}`);
process.exit(violations.length === 0 ? 0 : 1);
