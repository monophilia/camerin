import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { FORBIDDEN_IMPORTS } from "../src/contract/types";
import type { Json } from "../src/contract/types";
import { isText, listOf, shape } from "../src/shared/guards/primitives";

const ROOT_SPECIFIER = "@babylonjs/core";

// 根の指定は Babylon のすべてのモジュールのパスに当たるので、パスの照合からは外す
const FORBIDDEN_PATHS = FORBIDDEN_IMPORTS.filter((name) => name !== ROOT_SPECIFIER);

const isSourceMap = shape<{ readonly sources: readonly string[] }>({ sources: listOf(isText) });

const listSourceMaps = (dir: string): readonly string[] =>
  existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((entry) => entry.endsWith(".js.map")) : [];

const readSources = (path: string): readonly string[] | undefined => {
  try {
    const parsed: Json = JSON.parse(readFileSync(path, "utf8"));
    return isSourceMap(parsed) ? parsed.sources : undefined;
  } catch {
    return undefined;
  }
};

const forbiddenLines = (file: string, sources: readonly string[]): readonly string[] =>
  sources.flatMap((source) =>
    FORBIDDEN_PATHS.filter((forbidden) => source.includes(forbidden)).map((forbidden) => `${file}: ${source} (${forbidden})`),
  );

export const checkBundle = (dir: string): readonly string[] => {
  const files = listSourceMaps(dir);
  if (files.length === 0) return [`${dir}: .js.map が無い`];
  return files.flatMap((file) => {
    const sources = readSources(join(dir, file));
    return sources === undefined ? [`${file}: ソースマップとして読めない`] : forbiddenLines(file, sources);
  });
};

if (import.meta.main) {
  const { values } = parseArgs({ args: process.argv.slice(2), options: { dir: { type: "string" } } });
  const problems = checkBundle(resolve(values.dir ?? join(import.meta.dirname, "..", "out", "renderer")));
  for (const problem of problems) console.error(problem);
  process.exit(problems.length === 0 ? 0 : 1);
}
