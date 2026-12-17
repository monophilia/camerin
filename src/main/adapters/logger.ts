import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import type { LogFields, Logger } from "../../contract/types";

const LOG_FILE = "app.log";
const GENERATIONS = 3;
const SHIFT_ORDER = Array.from({ length: GENERATIONS - 1 }, (_, index) => GENERATIONS - 2 - index);

const isMissingFile = (error: unknown): error is { readonly code: "ENOENT" } =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

const moveIfExists = (from: string, to: string): void => {
  try {
    renameSync(from, to);
  } catch (error) {
    if (!isMissingFile(error)) throw error;
  }
};

export const createLogger = (dir: string, maxBytes: number): Logger => {
  const pathOf = (generation: number): string => join(dir, generation === 0 ? LOG_FILE : `${LOG_FILE}.${generation}`);
  const rotate = (): void => {
    for (const generation of SHIFT_ORDER) moveIfExists(pathOf(generation), pathOf(generation + 1));
  };
  const write = (level: "info" | "error", event: string, fields: LogFields): void => {
    try {
      mkdirSync(dir, { recursive: true });
      appendFileSync(pathOf(0), `${JSON.stringify({ time: new Date().toISOString(), level, event, fields })}\n`);
      if (statSync(pathOf(0)).size > maxBytes) rotate();
    } catch {
      return;
    }
  };
  return {
    info: (event, fields) => write("info", event, fields),
    error: (event, fields) => write("error", event, fields),
  };
};
