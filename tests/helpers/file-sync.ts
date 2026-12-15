import { open, readdir } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { onTestFinished, vi } from "vitest";

export const observeFileSyncs = async (dir: string): Promise<readonly (readonly string[])[]> => {
  const probe = await open(import.meta.filename, "r");
  const prototype = Object.getPrototypeOf(probe);
  await probe.close();
  const original = prototype.sync;
  const listings: (readonly string[])[] = [];
  const spy = vi.spyOn(prototype, "sync").mockImplementation(async function (this: FileHandle) {
    listings.push((await readdir(dir)).toSorted());
    return original.call(this);
  });
  onTestFinished(() => spy.mockRestore());
  return listings;
};
