import { readFile, realpath, stat } from "node:fs/promises";
import { extname, join, sep } from "node:path";
import { ASSET_PATHS, MODEL_CATALOG, MODEL_NAME, MODEL_SOURCES } from "../../contract/types";

export type AssetFile = { readonly bytes: Uint8Array<ArrayBuffer>; readonly contentType: string };

export type AssetRoots = { readonly assetRoot: string; readonly dataDir: string; readonly webRoot: string | null };

const MODEL_ID = new RegExp(MODEL_NAME.pattern);

const MODEL_CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

const WEB_CONTENT_TYPES: Readonly<Record<string, string>> = {
  ...MODEL_CONTENT_TYPES,
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const decode = (text: string): string | null => {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
};

const isPlainPart = (part: string): boolean => part !== "" && part !== "." && part !== "..";

const plainPath = (rest: string): string | null => {
  const path = decode(rest);
  if (path === null || path.includes("\0") || path.includes("\\")) return null;
  return path.split("/").every(isPlainPart) ? path : null;
};

const realPathOf = (path: string): Promise<string | null> => realpath(path).catch(() => null);

export const createAssetFiles = (roots: AssetRoots, maxBytes: number) => {
  const read = async (
    root: string,
    scope: string,
    path: string,
    contentTypes: Readonly<Record<string, string>>,
  ): Promise<AssetFile | null> => {
    const contentType = contentTypes[extname(path)];
    if (contentType === undefined) return null;
    const [realRoot, real] = await Promise.all([realPathOf(root), realPathOf(join(root, scope, path))]);
    if (realRoot === null || real === null) return null;
    if (!real.startsWith(join(realRoot, scope) + sep)) return null;
    const info = await stat(real).catch(() => null);
    if (info === null || !info.isFile() || info.size > maxBytes) return null;
    const bytes = await readFile(real).catch(() => null);
    return bytes === null || bytes.length > maxBytes ? null : { bytes: new Uint8Array(bytes), contentType };
  };

  const model = async (source: string, id: string, rest: string): Promise<AssetFile | null> => {
    const known = MODEL_SOURCES.find((candidate) => candidate === source);
    if (known === undefined || !MODEL_ID.test(id)) return null;
    const path = plainPath(rest);
    if (path === null) return null;
    const root =
      known === "builtin" ? join(roots.assetRoot, MODEL_CATALOG.builtinDir) : join(roots.dataDir, MODEL_CATALOG.userDir);
    return read(root, id, path, MODEL_CONTENT_TYPES);
  };

  const background = async (rel: string): Promise<AssetFile | null> =>
    decode(rel) === ASSET_PATHS.defaultBackground ? read(roots.assetRoot, "", ASSET_PATHS.defaultBackground, MODEL_CONTENT_TYPES) : null;

  const web = async (rel: string): Promise<AssetFile | null> => {
    const path = plainPath(rel);
    return roots.webRoot === null || path === null ? null : read(roots.webRoot, "", path, WEB_CONTENT_TYPES);
  };

  return { model, background, web };
};
