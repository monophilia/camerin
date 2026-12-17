import { mkdir, writeFile } from "node:fs/promises";
import { release } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { DEFAULT_SETTINGS, IRODORI } from "../../src/contract/types";
import type { Clock, Scheduler, TtsInstallStatus } from "../../src/contract/types";
import { createGuardedDownload } from "../../src/main/adapters/guarded-download";
import { createIrodoriWorker } from "../../src/main/adapters/irodori-worker";
import { createTtsInstallFiles } from "../../src/main/adapters/tts-install-files";
import { createEngineLifecycle } from "../../src/main/services/engine-lifecycle";
import { createSynthesis, parseWorkerLine, synthesizeLine, workerArgs } from "../../src/main/services/irodori-protocol";
import { createTtsInstall } from "../../src/main/services/tts-install";

type Phase = "args" | "install" | "start" | "synthesize" | "ready" | "unexpected";

type Report = {
  readonly ok: boolean;
  readonly phase: Phase;
  readonly readyMs: number | null;
  readonly synthMs: number | null;
  readonly wavBytes: number | null;
  readonly failure: string | null;
};

const SAMPLE_TEXT = "こんにちは。";
const WAV_HEADER_BYTES = 44;
const WAV_FILE = "smoke.wav";
const PERCENT_STEP = 10;
const REPO_ROOT = resolve(import.meta.dirname, "..", "..");

const clock: Clock = { now: () => performance.now() };

const scheduler: Scheduler = {
  after: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

const note = (message: string): void => {
  process.stderr.write(`[irodori-smoke ${Math.round(clock.now())}ms] ${message}\n`);
};

const failedAt = (phase: Phase, failure: string, readyMs: number | null = null): Report => ({
  ok: false,
  phase,
  readyMs,
  synthMs: null,
  wavBytes: null,
  failure,
});

const isInsideRepository = (folder: string): boolean => {
  const inside = relative(REPO_ROOT, folder);
  return inside === "" || (!inside.startsWith("..") && !isAbsolute(inside));
};

const progressNotifier = (): ((status: TtsInstallStatus) => void) => {
  const lastRef: { current: string } = { current: "" };
  return (status) => {
    const percent = status.totalBytes === 0 ? 0 : Math.floor((status.receivedBytes * 100) / status.totalBytes / PERCENT_STEP) * PERCENT_STEP;
    const key = `${status.phase}:${percent}:${status.failure}`;
    if (key === lastRef.current) return;
    lastRef.current = key;
    note(`install ${status.phase} ${status.receivedBytes}/${status.totalBytes} bytes failure=${status.failure}`);
  };
};

const run = async (rootDir: string): Promise<Report> => {
  const worker = createIrodoriWorker({
    launch: () => ttsInstall.launch(DEFAULT_SETTINGS),
    env: process.env,
    scheduler,
    protocol: { parseWorkerLine, workerArgs, synthesizeLine, createSynthesis },
  });
  const lifecycle = createEngineLifecycle({
    health: () => worker.health(),
    failed: () => worker.failed(),
    spawn: () => worker.spawn(),
    startTimeoutMs: IRODORI.readyTimeoutMs,
    clock,
    scheduler,
  });
  const ttsInstall = createTtsInstall({
    platform: { platform: process.platform, arch: process.arch, release: release() },
    paths: { rootDir },
    download: createGuardedDownload(),
    files: createTtsInstallFiles(rootDir),
    engine: lifecycle,
    notify: progressNotifier(),
    clock,
  });

  try {
    const before = await ttsInstall.status();
    note(`status before install: ${before.phase}`);
    const installStartedAt = clock.now();
    const installed = before.phase === "ready" ? { ok: true as const } : await ttsInstall.start();
    note(`install finished in ${Math.round(clock.now() - installStartedAt)}ms ok=${installed.ok}`);
    if (!installed.ok) return failedAt("install", installed.code);

    const startedAt = clock.now();
    const ensured = await lifecycle.ensureRunning("");
    const readyMs = Math.round(clock.now() - startedAt);
    note(`worker start finished in ${readyMs}ms ok=${ensured.ok}`);
    if (!ensured.ok) return failedAt("start", ensured.code, readyMs);

    const synthStartedAt = clock.now();
    const synthesized = await worker.synthesize({ text: SAMPLE_TEXT, speakerStyleId: IRODORI.styleNone });
    const synthMs = Math.round(clock.now() - synthStartedAt);
    note(`synthesis finished in ${synthMs}ms ok=${synthesized.ok}`);
    if (!synthesized.ok) return failedAt("synthesize", synthesized.code, readyMs);

    const wavBytes = synthesized.value.wav.length;
    if (wavBytes <= WAV_HEADER_BYTES) return failedAt("synthesize", "wav-empty", readyMs);
    await writeFile(join(rootDir, WAV_FILE), synthesized.value.wav);
    return { ok: true, phase: "ready", readyMs, synthMs, wavBytes, failure: null };
  } finally {
    await lifecycle.shutdown();
  }
};

const main = async (): Promise<Report> => {
  const [argument] = process.argv.slice(2);
  if (argument === undefined || argument === "") return failedAt("args", "folder-required");
  const rootDir = resolve(argument);
  if (isInsideRepository(rootDir)) return failedAt("args", "folder-inside-repository");
  await mkdir(rootDir, { recursive: true });
  return run(rootDir);
};

const report = await main().catch((error: Error) => {
  note(`unexpected: ${error.name}`);
  return failedAt("unexpected", error.name);
});

process.stdout.write(`${JSON.stringify(report)}\n`, () => process.exit(report.ok ? 0 : 1));
