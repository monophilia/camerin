import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { createLogger } from "../../src/main/adapters/logger";

const LOG_FILE = "app.log";
const TICK = "tick-";
const GENERATIONS = [LOG_FILE, `${LOG_FILE}.1`, `${LOG_FILE}.2`];
const SMALL_LIMIT = 300;
const WRITES = 40;

const makeDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "character-room-logger-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
};

const readLines = (dir: string, name: string): Promise<readonly string[]> =>
  readFile(join(dir, name), "utf8").then(
    (text) => text.split("\n").filter((line) => line !== ""),
    () => [],
  );

const tickNumber = (line: string): number => Number(String(JSON.parse(line).event).slice(TICK.length));

describe("createLogger", () => {
  it("ts-logger-rotate: 出来事は 1 行の JSON で app.log に書かれ、上限以内では世代を回さない", async () => {
    const dir = await makeDir();
    const logger = createLogger(dir, 1000000);

    logger.info("started", { marker: "field-value-1" });
    logger.error("failed", { code: "store-io" });
    const lines = await readLines(dir, LOG_FILE);

    expect(JSON.parse(lines[0] ?? "")).toEqual(expect.objectContaining({ event: "started", level: "info" }));
    expect(JSON.parse(lines[1] ?? "")).toEqual(expect.objectContaining({ event: "failed", level: "error" }));
    expect([lines.length, lines[0]?.includes("field-value-1"), lines[1]?.includes("store-io")]).toEqual([2, true, true]);
    expect((await readdir(dir)).sort()).toEqual([LOG_FILE]);
  });

  it("ts-logger-rotate: 上限を超えると app.log.1・app.log.2 へ送り、3 世代より古い行は消える", async () => {
    const dir = await makeDir();
    const logger = createLogger(dir, SMALL_LIMIT);

    for (const index of Array.from({ length: WRITES }, (_, i) => i)) logger.info(`${TICK}${index}`, { marker: "x" });

    const names = (await readdir(dir)).sort();
    const generations = await Promise.all([`${LOG_FILE}.2`, `${LOG_FILE}.1`, LOG_FILE].map((name) => readLines(dir, name)));
    const ticks = generations.flat().map(tickNumber);

    expect(names.filter((name) => !GENERATIONS.includes(name))).toEqual([]);
    expect(names).toEqual(expect.arrayContaining([`${LOG_FILE}.1`, `${LOG_FILE}.2`]));
    expect(ticks.every((tick, index) => index === 0 || tick === (ticks[index - 1] ?? -2) + 1)).toBe(true);
    expect(ticks.at(-1)).toBe(WRITES - 1);
    expect(ticks[0]).toBeGreaterThan(0);
  });
});
