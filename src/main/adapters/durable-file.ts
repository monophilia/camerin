import { randomUUID } from "node:crypto";
import { open, rename, rm } from "node:fs/promises";

const writeSynced = async (path: string, data: string | Uint8Array, mode: number | undefined): Promise<void> => {
  const handle = await open(path, "w", mode);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
};

export const replaceFileDurably = async (file: string, data: string | Uint8Array, mode?: number): Promise<void> => {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await writeSynced(temp, data, mode);
    await rename(temp, file);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
};
