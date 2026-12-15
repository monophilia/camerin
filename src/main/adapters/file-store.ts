import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Json, Result, StoreData } from "../../contract/types";
import { isStoreData } from "../../shared/guards/store";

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
    return isStoreData(parsed) ? parsed : null;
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
      const temp = join(dir, `${STORE_FILE}.${randomUUID()}.tmp`);
      try {
        await writeFile(temp, JSON.stringify(store), "utf8");
        await rename(temp, file);
        return { ok: true, value: true };
      } catch {
        await rm(temp, { force: true }).catch(() => undefined);
        return { ok: false, code: "store-io" };
      }
    },
  };
};
