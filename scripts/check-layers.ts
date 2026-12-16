import { existsSync, readdirSync, readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { join, posix, resolve } from "node:path";
import { parseArgs } from "node:util";
import { FORBIDDEN_IMPORTS } from "../src/contract/types";

interface LayerRule {
  readonly name: string;
  readonly dir: string;
  readonly mayRead: readonly string[];
  readonly typeOnlyRead: readonly string[];
  readonly externals: readonly string[];
}

interface ImportRef {
  readonly specifier: string;
  readonly line: number;
  readonly typeOnly: boolean;
}

interface Violation {
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

const NODE_BUILTINS = "Node の組み込みモジュール";

const LAYER_RULES: readonly LayerRule[] = [
  { name: "assets", dir: "assets/", mayRead: [], typeOnlyRead: [], externals: [] },
  { name: "contract", dir: "src/contract/", mayRead: [], typeOnlyRead: [], externals: [] },
  {
    name: "main.adapters",
    dir: "src/main/adapters/",
    mayRead: ["contract", "main.adapters", "shared"],
    typeOnlyRead: [],
    externals: ["electron", NODE_BUILTINS, "@modelcontextprotocol/sdk", "zod"],
  },
  {
    name: "main.app",
    dir: "src/main/app/",
    mayRead: ["contract", "main.adapters", "main.app", "main.http", "main.ipc", "main.services", "shared"],
    typeOnlyRead: [],
    externals: ["electron", NODE_BUILTINS, "hono", "@hono/node-server", "@hono/node-ws"],
  },
  {
    name: "main.http",
    dir: "src/main/http/",
    mayRead: ["contract", "main.http", "main.services", "shared"],
    typeOnlyRead: [],
    externals: ["hono"],
  },
  {
    name: "main.ipc",
    dir: "src/main/ipc/",
    mayRead: ["contract", "main.ipc", "main.services", "shared"],
    typeOnlyRead: [],
    externals: ["electron"],
  },
  {
    name: "main.services",
    dir: "src/main/services/",
    mayRead: ["contract", "main.services", "shared"],
    typeOnlyRead: [],
    externals: [],
  },
  { name: "preload", dir: "src/preload/", mayRead: ["contract"], typeOnlyRead: [], externals: ["electron"] },
  {
    name: "renderer.app",
    dir: "src/renderer/app/",
    mayRead: [
      "contract",
      "renderer.app",
      "renderer.bridge",
      "renderer.character",
      "renderer.hud",
      "renderer.platform",
      "renderer.rig",
      "renderer.speech",
      "shared",
    ],
    typeOnlyRead: [],
    externals: [],
  },
  {
    name: "renderer.bridge",
    dir: "src/renderer/bridge/",
    mayRead: ["contract", "renderer.bridge", "shared"],
    typeOnlyRead: ["main.http"],
    externals: ["hono"],
  },
  {
    name: "renderer.character",
    dir: "src/renderer/character/",
    mayRead: ["contract", "renderer.character", "shared"],
    typeOnlyRead: [],
    externals: [],
  },
  {
    name: "renderer.hud",
    dir: "src/renderer/hud/",
    mayRead: ["contract", "renderer.hud", "shared"],
    typeOnlyRead: [],
    externals: [],
  },
  {
    name: "renderer.platform",
    dir: "src/renderer/platform/",
    mayRead: ["contract", "renderer.platform", "shared"],
    typeOnlyRead: [],
    externals: [
      "@tauri-apps/api",
      "@tauri-apps/plugin-http",
      "@tauri-apps/plugin-websocket",
      "@tauri-apps/plugin-notification",
      "@tauri-apps/plugin-opener",
    ],
  },
  {
    name: "renderer.rig",
    dir: "src/renderer/rig/",
    mayRead: ["contract", "renderer.rig", "shared"],
    typeOnlyRead: [],
    externals: [],
  },
  {
    name: "renderer.speech",
    dir: "src/renderer/speech/",
    mayRead: ["contract", "renderer.speech", "shared"],
    typeOnlyRead: [],
    externals: [],
  },
  { name: "shared", dir: "src/shared/", mayRead: ["contract", "shared"], typeOnlyRead: [], externals: [] },
  {
    name: "tooling",
    dir: "scripts/",
    mayRead: ["contract", "shared", "tooling"],
    typeOnlyRead: [],
    externals: [NODE_BUILTINS],
  },
];

const NODE_BUILTIN_NAMES = builtinModules.filter((name) => name !== "bun" && !name.startsWith("bun:"));

const TYPE_ONLY_PATTERNS = [
  /^[ \t]*import\s+type\s[^;]*?\bfrom\s+(["'])([^"'\n]+)\1/gm,
  /^[ \t]*export\s+type\s[^;]*?\bfrom\s+(["'])([^"'\n]+)\1/gm,
];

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
  FORBIDDEN_IMPORTS.some((forbidden) =>
    forbidden.endsWith("/") ? specifier.startsWith(forbidden) : specifier === forbidden || specifier.startsWith(`${forbidden}/`),
  );

const isAllowedExternal = (specifier: string, externals: readonly string[]): boolean =>
  externals.some((external) =>
    external === NODE_BUILTINS ? isNodeBuiltin(specifier) : packageName(specifier) === external,
  );

const matchRefs = (source: string, patterns: readonly RegExp[], typeOnly: boolean) =>
  patterns.flatMap((pattern) =>
    [...source.matchAll(pattern)].flatMap((match) => {
      const specifier = match[2];
      const end = (match.index ?? 0) + match[0].length;
      return specifier === undefined
        ? []
        : [{ specifier, end, line: source.slice(0, end).split("\n").length, typeOnly }];
    }),
  );

const findImports = (source: string): readonly ImportRef[] => {
  const typeOnlyRefs = matchRefs(source, TYPE_ONLY_PATTERNS, true);
  const typeOnlyEnds = new Set(typeOnlyRefs.map(({ end }) => end));
  const valueRefs = matchRefs(source, IMPORT_PATTERNS, false).filter(({ end }) => !typeOnlyEnds.has(end));
  return [...typeOnlyRefs, ...valueRefs].map(({ specifier, line, typeOnly }) => ({ specifier, line, typeOnly }));
};

const relativeMessage = (
  file: string,
  rule: LayerRule,
  { specifier, typeOnly }: ImportRef,
): string | undefined => {
  const targetRule = ruleOf(posix.join(posix.dirname(file), specifier));
  if (targetRule === undefined) return `${specifier}: どの層にも当たらない`;
  if (rule.mayRead.includes(targetRule.name)) return undefined;
  if (rule.typeOnlyRead.includes(targetRule.name))
    return typeOnly ? undefined : `${specifier}: ${rule.name} は ${targetRule.name} を型だけ読める`;
  return `${specifier}: ${rule.name} は ${targetRule.name} を読めない`;
};

const externalMessage = (rule: LayerRule, specifier: string): string | undefined => {
  if (isForbidden(specifier)) return `${specifier}: FORBIDDEN_IMPORTS に当たる`;
  return isAllowedExternal(specifier, rule.externals)
    ? undefined
    : `${specifier}: ${rule.name} の外部ライブラリに無い`;
};

const importMessage = (file: string, rule: LayerRule, ref: ImportRef): string | undefined =>
  ref.specifier.startsWith(".") ? relativeMessage(file, rule, ref) : externalMessage(rule, ref.specifier);

const checkFile = (root: string, file: string): readonly Violation[] => {
  const rule = ruleOf(file);
  if (rule === undefined) return [{ file, line: 1, message: "どの層のディレクトリにも当たらない" }];
  return findImports(readFileSync(join(root, file), "utf8")).flatMap((ref) => {
    const message = importMessage(file, rule, ref);
    return message === undefined ? [] : [{ file, line: ref.line, message }];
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
