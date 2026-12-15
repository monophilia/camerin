import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, chmod, mkdir, readFile, rename, rm, stat, statfs } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { TtsInstallFiles } from "../../contract/types";
import { extractEntries } from "./archive-extract";

const succeeds = <T>(action: () => Promise<T>): Promise<boolean> =>
  action().then(
    () => true,
    () => false,
  );

const digestOf = async (path: string): Promise<string | null> => {
  try {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return hash.digest("hex");
  } catch {
    return null;
  }
};

const textOf = async (path: string, maxBytes: number): Promise<string | null> => {
  try {
    const info = await stat(path);
    return info.isFile() && info.size <= maxBytes ? await readFile(path, "utf8") : null;
  } catch {
    return null;
  }
};

const replace = async (from: string, to: string): Promise<boolean> => {
  try {
    await access(from);
    const existing = await stat(to).catch(() => null);
    if (existing?.isDirectory() === true) await rm(to, { recursive: true, force: true });
    await rename(from, to);
    return true;
  } catch {
    return false;
  }
};

export const createTtsInstallFiles = (rootDir: string, platform: NodeJS.Platform = process.platform): TtsInstallFiles => {
  const root = resolve(rootDir);
  const isBelowRoot = (path: string): boolean => {
    const inside = relative(root, resolve(path));
    return inside !== "" && inside.split(sep)[0] !== ".." && !isAbsolute(inside);
  };
  const isWithinRoot = (path: string): boolean => resolve(path) === root || isBelowRoot(path);
  return {
    exists: (path) => succeeds(() => stat(path)),
    size: (path) =>
      stat(path).then(
        (info) => (info.isFile() ? info.size : null),
        () => null,
      ),
    sha256: digestOf,
    readText: textOf,
    freeBytes: (dir) =>
      statfs(dir).then(
        (info) => info.bavail * info.bsize,
        () => null,
      ),
    ensureDir: async (dir) => isWithinRoot(dir) && (await succeeds(() => mkdir(dir, { recursive: true }))),
    extract: async (archive, kind, entries, targetDir, maxEntryBytes) =>
      isWithinRoot(targetDir) ? extractEntries(archive, kind, entries, targetDir, maxEntryBytes) : { ok: false, code: "tts-install-disk" },
    markExecutable: async (path) => isBelowRoot(path) && (platform === "win32" || (await succeeds(() => chmod(path, 0o755)))),
    rename: async (from, to) => isBelowRoot(from) && isBelowRoot(to) && (await replace(from, to)),
    remove: async (path) => isBelowRoot(path) && (await succeeds(() => rm(path, { recursive: true, force: true }))),
  };
};
