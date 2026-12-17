import { mkdir, readdir, readFile, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import type { ModelFolderFailure, Result } from "../../contract/types";
import type { ModelFileRead, ModelFolderPort } from "../../shared/model/check";

const MISSING: ModelFileRead = { kind: "missing" };
const OPENED: Result<true, ModelFolderFailure> = { ok: true, value: true };
const FAILED: Result<true, ModelFolderFailure> = { ok: false, code: "model-folder-failed" };

const isDirectory = (path: string): Promise<boolean> =>
  stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  );

const utf16Order = (a: string, b: string): number => Number(a > b) - Number(a < b);

export const listModelDirs = async (root: string): Promise<readonly string[]> => {
  const visible = (await readdir(root).catch(() => [])).filter((name) => !name.startsWith("."));
  const folderFlags = await Promise.all(visible.map((name) => isDirectory(join(root, name))));
  return visible.filter((_, index) => folderFlags[index] === true).sort(utf16Order);
};

const isInsideRoot = async (root: string, name: string): Promise<boolean> => (await realpath(join(root, name))) === join(await realpath(root), name);

const readInsideFolder = async (root: string, name: string, relativePath: string, maxBytes: number): Promise<ModelFileRead> => {
  const folder = join(await realpath(root), name);
  const target = await realpath(join(root, name, relativePath));
  if (!target.startsWith(folder + sep)) return MISSING;
  const info = await stat(target);
  if (!info.isFile()) return MISSING;
  return info.size > maxBytes ? { kind: "too-large", size: info.size } : { kind: "ok", bytes: new Uint8Array(await readFile(target)) };
};

export const createModelFolderPort = (root: string, name: string): ModelFolderPort => ({
  insideRoot: () => isInsideRoot(root, name).catch(() => false),
  read: (relativePath, maxBytes) => readInsideFolder(root, name, relativePath, maxBytes).catch(() => MISSING),
});

export const openModelFolder = async (dir: string, open: (path: string) => Promise<string>): Promise<Result<true, ModelFolderFailure>> => {
  try {
    await mkdir(dir, { recursive: true });
    return (await open(dir)) === "" ? OPENED : FAILED;
  } catch {
    return FAILED;
  }
};
