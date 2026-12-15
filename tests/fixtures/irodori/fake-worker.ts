#!/usr/bin/env bun
import { appendFileSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

type Mode = "ok" | "fatal" | "old-protocol" | "garbage" | "exit-mid" | "silent" | "progress" | "oversized";

type Config = {
  readonly mode: Mode;
  readonly log: string;
  readonly progressMs: number;
  readonly progressRows: number;
};

const RESPONSE_DELAY_MS = 20;
const OVERSIZED_PAD_BYTES = 4 * 1024 * 1024 + 1;
const SAMPLES_PER_CHUNK = 2;
const BYTES_PER_SAMPLE = 2;

const modelPath = process.argv[3] ?? "";
const config: Config = JSON.parse(readFileSync(modelPath, "utf8"));

const record = (entry: object): void => appendFileSync(config.log, `${JSON.stringify(entry)}\n`);

const emit = (row: object): void => {
  process.stdout.write(`${JSON.stringify(row)}\n`);
};

const emitThenExit = (line: string, code: number): void => {
  process.stdout.write(`${line}\n`, () => process.exit(code));
};

const readyRow = (protocol: number): object => ({
  type: "ready",
  protocol,
  version: "0.18.1",
  defaults: {},
  model: {
    name: "Irodori-TTS-v5-Small-MF",
    size_label: "1.3B",
    sample_rate: 48000,
    voices: [{ name: "none", language: "", gender: "", description: "speaks without a reference recording" }],
    voice_files: true,
  },
});

const chunkRow = (id: string, seq: number): object => ({
  type: "chunk",
  id,
  seq,
  pcm: Buffer.alloc(SAMPLES_PER_CHUNK * BYTES_PER_SAMPLE, Number(id)).toString("base64"),
});

const endRow = (id: string): object => ({
  type: "end",
  id,
  seed: 7230301084584055,
  samples: SAMPLES_PER_CHUNK * 2,
  stop: "complete",
});

const finish = (id: string): void => {
  emit(chunkRow(id, 0));
  emit(chunkRow(id, 1));
  record({ event: "end", id });
  emit(endRow(id));
};

const progressThenFinish = (id: string, remaining: number): void => {
  if (remaining === 0) return finish(id);
  emit({ type: "progress", id, done: config.progressRows - remaining });
  setTimeout(() => progressThenFinish(id, remaining - 1), config.progressMs);
};

const respond: Readonly<Record<Mode, (id: string) => void>> = {
  ok: (id) => {
    setTimeout(() => finish(id), RESPONSE_DELAY_MS);
  },
  fatal: () => undefined,
  "old-protocol": (id) => respond.ok(id),
  garbage: (id) => respond.ok(id),
  "exit-mid": (id) => emitThenExit(JSON.stringify(chunkRow(id, 0)), 1),
  silent: (id) => emit(chunkRow(id, 0)),
  progress: (id) => progressThenFinish(id, config.progressRows),
  oversized: (id) => {
    emit({ type: "progress", id, pad: "x".repeat(OVERSIZED_PAD_BYTES) });
    respond.ok(id);
  },
};

const startup: Readonly<Record<Mode, () => void>> = {
  ok: () => emit(readyRow(4)),
  fatal: () => emitThenExit(JSON.stringify({ type: "fatal", error: { code: "model_load_failed" } }), 1),
  "old-protocol": () => emit(readyRow(3)),
  garbage: () => {
    process.stdout.write("loading model...\n");
  },
  "exit-mid": () => emit(readyRow(4)),
  silent: () => emit(readyRow(4)),
  progress: () => emit(readyRow(4)),
  oversized: () => emit(readyRow(4)),
};

const onLine = (line: string): void => {
  const request: { readonly type: string; readonly id: string } = JSON.parse(line);
  record({ event: "in", type: request.type, id: request.id });
  if (request.type === "synthesize") respond[config.mode](request.id);
};

record({ event: "start", argv: process.argv.slice(2), env: process.env, pid: process.pid });
startup[config.mode]();

createInterface({ input: process.stdin })
  .on("line", onLine)
  .on("close", () => process.exit(0));
