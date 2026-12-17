import { spawn } from "node:child_process";
import { statSync } from "node:fs";
import type { EngineHandle, Result } from "../../contract/types";

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};

export const spawnEngine = (path: string, args: readonly string[]): Result<EngineHandle, "tts-engine-missing"> => {
  if (!isFile(path)) return { ok: false, code: "tts-engine-missing" };
  const child = spawn(path, args, { shell: false, stdio: "ignore" });
  const exited = new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
    child.once("error", () => resolve());
  });
  return {
    ok: true,
    value: {
      stop: async (graceMs) => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        const forceKill = setTimeout(() => child.kill("SIGKILL"), graceMs);
        child.kill("SIGTERM");
        await exited;
        clearTimeout(forceKill);
      },
    },
  };
};
