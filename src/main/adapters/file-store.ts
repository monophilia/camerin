import { readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import type { Json, Result, StoreData } from "../../contract/types";
import { isStoreData, normalizeStoreJson } from "../../shared/guards/store";
import { replaceFileDurably } from "./durable-file";

type FileStore = {
  read(): Promise<Result<StoreData | null, "store-io">>;
  write(store: StoreData): Promise<Result<true, "store-io">>;
};

const STORE_FILE = "store.json";

const isMissingFile = (error: unknown): error is { readonly code: "ENOENT" } =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

const parseStore = (text: string): StoreData | null => {
  try {
    const parsed: Json = JSON.parse(text);
    const normalized = normalizeStoreJson(parsed);
    return isStoreData(normalized) ? normalized : null;
  } catch {
    return null;
  }
};

export const createFileStore = (dir: string): FileStore => {
  const file = join(dir, STORE_FILE);
  return {
    read: async () => {
      try {
        const store = parseStore(await readFile(file, "utf8"));
        if (store !== null) return { ok: true, value: store };
        await rename(file, join(dir, `store.corrupt-${Date.now()}.json`));
        return { ok: true, value: null };
      } catch (error) {
        return isMissingFile(error) ? { ok: true, value: null } : { ok: false, code: "store-io" };
      }
    },
    write: async (store) => {
      try {
        await replaceFileDurably(file, JSON.stringify(store));
        return { ok: true, value: true };
      } catch {
        return { ok: false, code: "store-io" };
      }
    },
  };
};
