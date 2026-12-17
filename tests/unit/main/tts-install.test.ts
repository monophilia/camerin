import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, EMPTY_STORE, IRODORI, IRODORI_MODEL, IRODORI_RUNTIMES } from "../../../src/contract/types";
import type {
  DownloadRequest,
  Result,
  Settings,
  StoreData,
  StoreFailure,
  StoreMutation,
  TtsInstallFailure,
  TtsInstallFiles,
  TtsInstallStatus,
} from "../../../src/contract/types";
import { createTtsInstall, startAndSelectIrodori } from "../../../src/main/services/tts-install";
import type { TtsInstallPlatform } from "../../../src/main/services/tts-install";

const ROOT = "/data/tts";
const RUNTIME = IRODORI_RUNTIMES["darwin-arm64"];
const RUNTIME_DIR = `${ROOT}/${IRODORI.runtimeDir}`;
const MODEL_DIR = `${ROOT}/${IRODORI.modelDir}`;
const EXECUTABLE = `${RUNTIME_DIR}/${RUNTIME.executable}`;
const MODEL = `${MODEL_DIR}/${IRODORI_MODEL.file}`;
const PART = `${MODEL}${IRODORI.partSuffix}`;
const WRONG_SHA = "0".repeat(64);

const MAC: TtsInstallPlatform = { platform: "darwin", arch: "arm64", release: "24.1.0" };

type Stored = { readonly size: number; readonly sha256: string; readonly text: string };
type Outcome = Result<{ readonly bytes: number }, TtsInstallFailure>;
type Call = {
  readonly request: DownloadRequest;
  readonly onProgress: (receivedBytes: number) => void;
  readonly cancelled: () => boolean;
  write(entry: Stored): void;
};
type Script = (call: Call) => Promise<Outcome | undefined>;

const SUMS_TEXT = `${RUNTIME.sha256}  ${RUNTIME.asset}\n`;
const SUMS_FILE: Stored = { size: SUMS_TEXT.length, sha256: "", text: SUMS_TEXT };
const ARCHIVE_FILE: Stored = { size: RUNTIME.bytes, sha256: RUNTIME.sha256, text: "" };
const MODEL_FILE: Stored = { size: IRODORI_MODEL.bytes, sha256: IRODORI_MODEL.sha256, text: "" };
const BINARY_FILE: Stored = { size: 1, sha256: "", text: "" };
const PARTIAL_FILE: Stored = { size: 1000, sha256: "", text: "" };

type World = {
  readonly platform: TtsInstallPlatform;
  readonly free: number | null;
  readonly sums: Stored;
  readonly archive: Stored;
  readonly model: Stored;
  readonly extraction: Result<true, "tts-install-archive" | "tts-install-disk">;
  readonly existing: Readonly<Record<string, Stored>>;
  readonly script: Script | undefined;
  readonly stop: () => Promise<void>;
  readonly time: { now: number };
};

const BASE_WORLD: Omit<World, "time"> = {
  platform: MAC,
  free: IRODORI.minFreeBytes,
  sums: SUMS_FILE,
  archive: ARCHIVE_FILE,
  model: MODEL_FILE,
  extraction: { ok: true, value: true },
  existing: {},
  script: undefined,
  stop: async () => undefined,
};

const under = (path: string, parent: string): boolean => path === parent || path.startsWith(`${parent}/`);
const isModelRequest = (request: DownloadRequest): boolean => request.url === IRODORI_MODEL.url;

const labelOf = (url: string): string => {
  if (url === RUNTIME.sumsUrl) return "sums";
  if (url === RUNTIME.url) return "archive";
  return url === IRODORI_MODEL.url ? "model" : url;
};

const rig = (overrides: Partial<World> = {}) => {
  const world: World = { ...BASE_WORLD, time: { now: 0 }, ...overrides };
  const stored = new Map<string, Stored>(Object.entries(world.existing));
  const ops: string[] = [];
  const placed: string[] = [];
  const requests: DownloadRequest[] = [];
  const notified: { readonly status: TtsInstallStatus; readonly at: number }[] = [];

  const files: TtsInstallFiles = {
    exists: async (path) => stored.has(path),
    size: async (path) => stored.get(path)?.size ?? null,
    sha256: async (path) => stored.get(path)?.sha256 ?? null,
    readText: async (path) => stored.get(path)?.text ?? null,
    freeBytes: async () => world.free,
    ensureDir: async () => true,
    extract: async (archive, _kind, entries, targetDir) => {
      if (!stored.has(archive)) return { ok: false, code: "tts-install-archive" };
      if (!world.extraction.ok) return world.extraction;
      for (const { file } of entries) stored.set(`${targetDir}/${file}`, BINARY_FILE);
      return { ok: true, value: true };
    },
    markExecutable: async (path) => {
      ops.push(`chmod:${path.split("/").at(-1)}`);
      return stored.has(path);
    },
    rename: async (from, to) => {
      const moving = [...stored].filter(([path]) => under(path, from));
      if (moving.length === 0) return false;
      for (const [path] of [...stored].filter(([key]) => under(key, to))) stored.delete(path);
      for (const [path, entry] of moving) {
        stored.delete(path);
        stored.set(`${to}${path.slice(from.length)}`, entry);
      }
      placed.push(to);
      return true;
    },
    remove: async (path) => {
      ops.push(`remove:${path.slice(ROOT.length + 1)}`);
      for (const key of [...stored.keys()].filter((candidate) => under(candidate, path))) stored.delete(key);
      return true;
    },
  };

  const fixed = (request: DownloadRequest, onProgress: (receivedBytes: number) => void): Outcome => {
    const served: readonly (readonly [string, Stored])[] = [
      [RUNTIME.sumsUrl, world.sums],
      [RUNTIME.url, world.archive],
      [IRODORI_MODEL.url, world.model],
    ];
    const entry = served.find(([url]) => url === request.url)?.[1];
    if (entry === undefined) return { ok: false, code: "tts-install-network" };
    stored.set(request.destination, entry);
    onProgress(entry.size);
    return { ok: true, value: { bytes: entry.size } };
  };

  const notify = (status: TtsInstallStatus): void => {
    notified.push({ status, at: world.time.now });
  };

  const install = createTtsInstall({
    platform: world.platform,
    paths: { rootDir: ROOT },
    download: {
      download: async (request, onProgress, cancelled) => {
        requests.push(request);
        ops.push(`download:${labelOf(request.url)}`);
        const scripted = await world.script?.({
          request,
          onProgress,
          cancelled,
          write: (entry) => {
            stored.set(request.destination, entry);
          },
        });
        return scripted ?? fixed(request, onProgress);
      },
    },
    files,
    engine: {
      stop: async () => {
        ops.push("engine.stop");
        await world.stop();
      },
    },
    notify,
    clock: { now: () => world.time.now },
  });

  return { install, stored, ops, placed, requests, notified, time: world.time };
};

const deferred = () => {
  const gate: { open: () => void } = { open: () => undefined };
  const promise = new Promise<void>((resolve) => {
    gate.open = resolve;
  });
  return { promise, open: () => gate.open() };
};

const heldStop = () => {
  const reached = deferred();
  const gate = deferred();
  return {
    reached: reached.promise,
    release: gate.open,
    stop: async (): Promise<void> => {
      reached.open();
      await gate.promise;
    },
  };
};

const codeOf = (result: Result<true, TtsInstallFailure>): TtsInstallFailure | "ok" => (result.ok ? "ok" : result.code);

const settingsWith = (irodori: Partial<Settings["voice"]["irodori"]>): Settings => ({
  ...DEFAULT_SETTINGS,
  voice: { ...DEFAULT_SETTINGS.voice, irodori: { ...DEFAULT_SETTINGS.voice.irodori, ...irodori } },
});

describe("tts-install", () => {
  it("tm-install-status: ファイルが無ければ absent、実行ファイルと正しい大きさのモデルが在れば ready、モデルの大きさが違えば absent", async () => {
    const world = rig();
    const first = await world.install.status();
    world.stored.set(EXECUTABLE, BINARY_FILE);
    world.stored.set(MODEL, MODEL_FILE);
    const second = await world.install.status();
    world.stored.set(MODEL, { ...MODEL_FILE, size: IRODORI_MODEL.bytes - 1 });
    const third = await world.install.status();
    const phases = [first, second, third].map((status) => status.phase);

    expect(phases).toEqual(["absent", "ready", "absent"]);
    expect([first.failure, second.failure, third.failure]).toEqual([null, null, null]);
    expect([first.installedPaths, second.installedPaths, third.installedPaths]).toEqual([null, { executable: EXECUTABLE, modelPath: MODEL }, null]);
  });

  it("tm-install-unsupported: 対応しない機械は unsupported で、取得は tts-install-unsupported。何も取得しない", async () => {
    const machines: readonly TtsInstallPlatform[] = [
      { platform: "darwin", arch: "x64", release: "24.1.0" },
      { platform: "linux", arch: "arm64", release: "6.8.0" },
      { platform: "darwin", arch: "arm64", release: "23.6.0" },
      { platform: "darwin", arch: "arm64", release: "24.0.0" },
    ];
    const worlds = machines.map((platform) => rig({ platform }));
    const phases = await Promise.all(worlds.map(async (world) => (await world.install.status()).phase));
    const starts = await Promise.all(worlds.slice(0, 3).map((world) => world.install.start()));

    expect({ phases, start: starts[2] }).toEqual({
      phases: ["unsupported", "unsupported", "unsupported", "absent"],
      start: { ok: false, code: "tts-install-unsupported" },
    });
    expect(starts.map(codeOf)).toEqual(["tts-install-unsupported", "tts-install-unsupported", "tts-install-unsupported"]);
    expect(worlds.flatMap((world) => world.requests)).toEqual([]);
  });

  it("tm-install-flow: 書庫を検証して取り出し、モデルを途中のファイルへ取って検証し、置き換えて ready になる", async () => {
    const world = rig();
    const result = await world.install.start();
    const distinct = (phase: string, index: number, all: readonly string[]): boolean => all.indexOf(phase) === index;

    expect({
      phases: world.notified.map(({ status }) => status.phase).filter(distinct),
      final: (await world.install.status()).phase,
      model: world.stored.has(MODEL),
      part: world.stored.has(PART),
    }).toEqual({ phases: ["downloading-runtime", "downloading-model", "verifying", "ready"], final: "ready", model: true, part: false });
    expect(result).toEqual({ ok: true, value: true });
    expect(world.stored.has(EXECUTABLE)).toBe(true);
    expect(world.ops.filter((op) => op === "engine.stop" || op.startsWith("download:") || op.startsWith("chmod:"))).toEqual([
      "engine.stop",
      "download:sums",
      "download:archive",
      "chmod:speech",
      "download:model",
    ]);
    expect(
      world.notified.flatMap(({ status }) => (status.phase === "downloading-model" ? [status.totalBytes] : [])).at(-1),
    ).toBe(IRODORI_MODEL.bytes);
    const statuses = world.notified.map(({ status }) => status);
    const notReady = statuses.filter((status) => status.phase !== "ready");
    const ready = statuses.filter((status) => status.phase === "ready");
    expect({
      notReadyPaths: notReady.map((status) => status.installedPaths),
      notReadyLeak: JSON.stringify(notReady).includes(ROOT),
      readyPaths: ready.map((status) => status.installedPaths),
      readyRestLeak: JSON.stringify(ready.map((status) => ({ ...status, installedPaths: null }))).includes(ROOT),
    }).toEqual({
      notReadyPaths: notReady.map(() => null),
      notReadyLeak: false,
      readyPaths: [{ executable: EXECUTABLE, modelPath: MODEL }],
      readyRestLeak: false,
    });
  });

  it("tm-install-checksum: 書庫の SHA-256・大きさ・SHA256SUMS の行・モデルの SHA-256 のどれが違っても tts-install-checksum", async () => {
    const archiveSha = rig({ archive: { ...ARCHIVE_FILE, sha256: WRONG_SHA } });
    const archiveSize = rig({ archive: { ...ARCHIVE_FILE, size: RUNTIME.bytes + 1 } });
    const sumsLine = rig({ sums: { ...SUMS_FILE, text: `${WRONG_SHA}  ${RUNTIME.asset}\n` } });
    const modelSha = rig({ model: { ...MODEL_FILE, sha256: WRONG_SHA } });
    const worlds = [archiveSha, archiveSize, sumsLine, modelSha];
    const results = await Promise.all(worlds.map((world) => world.install.start()));
    const statuses = await Promise.all(worlds.map((world) => world.install.status()));

    expect({
      codes: results.map(codeOf),
      runtimeFiles: [archiveSha, archiveSize, sumsLine].flatMap((world) => [...world.stored.keys()].filter((path) => under(path, RUNTIME_DIR))).length,
      partLeft: modelSha.stored.has(PART),
    }).toEqual({
      codes: ["tts-install-checksum", "tts-install-checksum", "tts-install-checksum", "tts-install-checksum"],
      runtimeFiles: 0,
      partLeft: false,
    });
    expect(statuses.map((status) => [status.phase, status.failure])).toEqual([
      ["failed", "tts-install-checksum"],
      ["failed", "tts-install-checksum"],
      ["failed", "tts-install-checksum"],
      ["failed", "tts-install-checksum"],
    ]);
    expect([archiveSha, archiveSize, sumsLine].flatMap((world) => world.placed.filter((path) => path === RUNTIME_DIR))).toEqual([]);
    expect(modelSha.stored.has(MODEL)).toBe(false);
  });

  it("tm-install-failures: 取得の口の失敗と取り出しの失敗は、その失敗コードの failed になり、モデルの途中のファイルは残る", async () => {
    const downloadFailures = [
      "tts-install-network",
      "tts-install-forbidden-host",
      "tts-install-stalled",
      "tts-install-too-large",
    ] as const;
    const modelRuns = await Promise.all(
      downloadFailures.map(async (code) => {
        const world = rig({
          script: async ({ request, write }) => {
            if (!isModelRequest(request)) return undefined;
            write(PARTIAL_FILE);
            return { ok: false, code };
          },
        });
        const result = await world.install.start();
        return { result, status: await world.install.status(), partLeft: world.stored.has(PART), world };
      }),
    );
    const archiveWorld = rig({ extraction: { ok: false, code: "tts-install-archive" } });
    const archiveResult = await archiveWorld.install.start();
    const archiveStatus = await archiveWorld.install.status();
    const runs = [...modelRuns, { result: archiveResult, status: archiveStatus, partLeft: false, world: archiveWorld }];

    expect({
      failures: runs.map(({ status }) => status.failure),
      partLeft: modelRuns.every(({ partLeft }) => partLeft),
    }).toEqual({
      failures: [
        "tts-install-network",
        "tts-install-forbidden-host",
        "tts-install-stalled",
        "tts-install-too-large",
        "tts-install-archive",
      ],
      partLeft: true,
    });
    expect(runs.map(({ result }) => codeOf(result))).toEqual(runs.map(({ status }) => status.failure));
    expect(runs.map(({ status }) => status.phase)).toEqual(["failed", "failed", "failed", "failed", "failed"]);
    expect(archiveWorld.placed.filter((path) => path === RUNTIME_DIR)).toEqual([]);
    expect(archiveWorld.requests.map(({ url }) => labelOf(url))).toEqual(["sums", "archive"]);
  });

  it("tm-install-disk: 空きが minFreeBytes ちょうどなら始め、1 バイト少なければ tts-install-disk で何も取得しない", async () => {
    const atLimit = rig({ free: IRODORI.minFreeBytes });
    const belowLimit = rig({ free: IRODORI.minFreeBytes - 1 });
    const unknown = rig({ free: null });
    const atLimitResult = await atLimit.install.start();
    const underResult = await belowLimit.install.start();
    const unknownResult = await unknown.install.start();

    expect([atLimitResult.ok, underResult, belowLimit.requests.length]).toEqual([
      true,
      { ok: false, code: "tts-install-disk" },
      0,
    ]);
    expect(unknownResult).toEqual({ ok: false, code: "tts-install-disk" });
    expect(unknown.requests).toEqual([]);
  });

  it("tm-install-busy-cancel: 取得中の 2 回目の取得と削除は tts-install-busy で、取り消すと途中のファイルを残して tts-install-cancelled の failed になり、次の取得は続きから始まる", async () => {
    const modelReached = deferred();
    const gate = deferred();
    const world = rig({
      script: async ({ request, cancelled, write }) => {
        if (!isModelRequest(request) || request.resume) return undefined;
        modelReached.open();
        await gate.promise;
        write(PARTIAL_FILE);
        return cancelled() ? { ok: false, code: "tts-install-cancelled" } : { ok: true, value: { bytes: PARTIAL_FILE.size } };
      },
    });

    const first = world.install.start();
    await Promise.race([modelReached.promise, first]);
    const second = await world.install.start();
    const remove = await world.install.remove();
    const during = (await world.install.status()).phase;
    world.install.cancel();
    gate.open();
    const cancelled = await first;
    const afterCancel = await world.install.status();
    const partKept = world.stored.has(PART);
    const retry = await world.install.start();
    const resume = world.requests.filter(isModelRequest).at(-1)?.resume;

    expect({ second, remove, afterCancel: afterCancel.failure, resume }).toEqual({
      second: { ok: false, code: "tts-install-busy" },
      remove: { ok: false, code: "tts-install-busy" },
      afterCancel: "tts-install-cancelled",
      resume: true,
    });
    expect({ during, cancelled, phase: afterCancel.phase, partKept, retry }).toEqual({
      during: "downloading-model",
      cancelled: { ok: false, code: "tts-install-cancelled" },
      phase: "failed",
      partKept: true,
      retry: { ok: true, value: true },
    });
    expect((await world.install.status()).phase).toBe("ready");
  });

  it("tm-install-live-at-start: 取得を受けた時点から取得中で、エンジンが止まるのを待つ間も status は downloading-runtime で、通知は 1 回", async () => {
    const held = heldStop();
    const world = rig({ stop: held.stop });

    const running = world.install.start();
    await Promise.race([held.reached, running]);
    const during = await world.install.status();
    const noticedDuring = world.notified.map(({ status }) => status);
    held.release();
    const result = await running;

    expect({ during: [during.phase, during.receivedBytes, during.totalBytes], noticedDuring }).toEqual({
      during: ["downloading-runtime", 0, RUNTIME.bytes],
      noticedDuring: [{ phase: "downloading-runtime", receivedBytes: 0, totalBytes: RUNTIME.bytes, failure: null, installedPaths: null }],
    });
    expect(result).toEqual({ ok: true, value: true });
    expect(
      world.notified.filter(({ status }) => status.phase === "downloading-runtime" && status.receivedBytes === 0),
    ).toHaveLength(1);
  });

  it("tm-install-live-disk: 空きが足りない時は、取得中を知らせた後に failed（tts-install-disk）を知らせ、取得中のまま残らない。エンジンは止めない", async () => {
    const world = rig({ free: IRODORI.minFreeBytes - 1 });
    const result = await world.install.start();
    const after = await world.install.status();

    expect(world.notified.map(({ status }) => [status.phase, status.failure])).toEqual([
      ["downloading-runtime", null],
      ["failed", "tts-install-disk"],
    ]);
    expect({ result, phase: after.phase, failure: after.failure, stopped: world.ops.includes("engine.stop"), requests: world.requests.length }).toEqual({
      result: { ok: false, code: "tts-install-disk" },
      phase: "failed",
      failure: "tts-install-disk",
      stopped: false,
      requests: 0,
    });
    expect(JSON.stringify(world.notified.map(({ status }) => status))).not.toContain(ROOT);
  });

  it("tm-install-live-guards: 対応しない機械と取得中の 2 回目の取得は何も知らせず、エンジンを待つ間の取り消しは failed（tts-install-cancelled）を続けて知らせる", async () => {
    const unsupported = rig({ platform: { platform: "linux", arch: "arm64", release: "6.8.0" } });
    const unsupportedResult = await unsupported.install.start();
    const held = heldStop();
    const world = rig({ stop: held.stop });

    const running = world.install.start();
    await Promise.race([held.reached, running]);
    const busy = await world.install.start();
    const noticedAfterBusy = world.notified.length;
    world.install.cancel();
    held.release();
    const cancelled = await running;
    const after = await world.install.status();

    expect({ unsupportedResult, unsupportedNotified: unsupported.notified, busy, noticedAfterBusy }).toEqual({
      unsupportedResult: { ok: false, code: "tts-install-unsupported" },
      unsupportedNotified: [],
      busy: { ok: false, code: "tts-install-busy" },
      noticedAfterBusy: 1,
    });
    expect(world.notified.map(({ status }) => [status.phase, status.failure])).toEqual([
      ["downloading-runtime", null],
      ["failed", "tts-install-cancelled"],
    ]);
    expect({ cancelled, phase: after.phase, failure: after.failure, requests: world.requests.length }).toEqual({
      cancelled: { ok: false, code: "tts-install-cancelled" },
      phase: "failed",
      failure: "tts-install-cancelled",
      requests: 0,
    });
  });

  it("tm-install-remove: エンジンを止めてから、実行ファイルとモデルの置き場を消して absent になる", async () => {
    const world = rig({ existing: { [EXECUTABLE]: BINARY_FILE, [MODEL]: MODEL_FILE } });
    const before = (await world.install.status()).phase;
    const result = await world.install.remove();

    expect({ order: world.ops, phase: (await world.install.status()).phase }).toEqual({
      order: ["engine.stop", "remove:runtime", "remove:models"],
      phase: "absent",
    });
    expect({ before, result, files: world.stored.size, notified: world.notified.at(-1)?.status.phase }).toEqual({
      before: "ready",
      result: { ok: true, value: true },
      files: 0,
      notified: "absent",
    });
    expect(world.notified.at(-1)?.status.installedPaths).toBeNull();
  });

  it("tm-install-launch: 設定のパスが空なら取得した置き場のパス、空でなければ設定のパス。対応しない機械では設定のパスが空なら null", () => {
    const unsupported: TtsInstallPlatform = { platform: "linux", arch: "arm64", release: "6.8.0" };
    const custom = settingsWith({ binaryPath: "/x/speech", modelPath: "/x/m.gguf" });
    const unsupportedEmpty = rig({ platform: unsupported }).install.launch(DEFAULT_SETTINGS);
    const fromInstall = rig().install.launch(settingsWith({ voiceFilePath: "/x/v.voice.gguf" }));
    const customLaunch = rig().install.launch(custom);
    const unsupportedCustom = rig({ platform: unsupported }).install.launch(custom);
    const expected = { executable: "/x/speech", modelPath: "/x/m.gguf", voiceFilePath: "", modelDir: MODEL_DIR };

    expect([unsupportedEmpty, fromInstall?.executable.endsWith("/tts/runtime/speech"), customLaunch]).toEqual([
      null,
      true,
      expected,
    ]);
    expect(fromInstall).toEqual({ executable: EXECUTABLE, modelPath: MODEL, voiceFilePath: "/x/v.voice.gguf", modelDir: MODEL_DIR });
    expect(unsupportedCustom).toEqual(expected);
  });

  it("tm-install-progress-rate: 取得中の通知は progressMinIntervalMs に 1 回までで、段が変わった時は間隔によらず知らせる", async () => {
    const time = { now: 0 };
    const world = rig({
      time,
      script: async ({ request, onProgress, write }) => {
        if (!isModelRequest(request)) return undefined;
        for (const at of [100, 499, 500, 999, 1000]) {
          time.now = at;
          onProgress(at * 1000);
        }
        time.now = 1001;
        write(MODEL_FILE);
        return { ok: true, value: { bytes: IRODORI_MODEL.bytes } };
      },
    });
    await world.install.start();

    const notifiedAt = world.notified
      .filter(({ status }) => status.phase === "downloading-model" || status.phase === "verifying")
      .map(({ at }) => at);

    expect(notifiedAt).toEqual([0, 500, 1000, 1001]);
    expect(world.notified.filter(({ status }) => status.phase === "downloading-model").map(({ status }) => status.receivedBytes)).toEqual([
      0, 500000, 1000000,
    ]);
  });

  it("tm-install-part-complete: モデルの途中のファイルが bytes と同じ大きさなら取得せずに検証して ready。bytes を超えていれば消して先頭から取り直す", async () => {
    const full = rig({ existing: { [PART]: MODEL_FILE } });
    await full.install.start();
    const over = rig({ existing: { [PART]: { ...MODEL_FILE, size: IRODORI_MODEL.bytes + 1 } } });
    await over.install.start();
    const overRequests = over.requests.filter(isModelRequest);

    expect({
      requestsWhenFull: full.requests.filter(isModelRequest).length,
      finalWhenFull: (await full.install.status()).phase,
      resumeWhenOver: overRequests[0]?.resume,
    }).toEqual({ requestsWhenFull: 0, finalWhenFull: "ready", resumeWhenOver: false });
    expect(overRequests).toHaveLength(1);
    expect(over.ops).toContain(`remove:${IRODORI.modelDir}/${IRODORI_MODEL.file}${IRODORI.partSuffix}`);
    expect((await over.install.status()).phase).toBe("ready");
  });
});

describe("導入の完了で音声エンジンを Irodori-TTS にする", () => {
  const storeWith = (engine: Settings["voice"]["engine"]) => {
    const settings: Settings = { ...DEFAULT_SETTINGS, voice: { ...DEFAULT_SETTINGS.voice, engine, enginePath: "/opt/aivis/run", speakerStyleId: 3 } };
    const mutations: StoreMutation[] = [];
    const store = {
      snapshot: (): StoreData => ({ ...EMPTY_STORE, settings }),
      mutate: async (mutation: StoreMutation): Promise<Result<StoreData, StoreFailure>> => {
        mutations.push(mutation);
        return { ok: true, value: EMPTY_STORE };
      },
    };
    return { settings, store, mutations };
  };

  it("tm-install-select: 取得が成功で終わった時、音声エンジンが aivis なら irodori にして保存し、ほかの設定は変えない", async () => {
    const { settings, store, mutations } = storeWith("aivis");
    const result = await startAndSelectIrodori(rig().install, store);
    expect({ result, mutations }).toEqual({
      result: { ok: true, value: true },
      mutations: [{ op: "settings.update", settings: { ...settings, voice: { ...settings.voice, engine: "irodori" } } }],
    });
  });

  it("tm-install-select: 音声エンジンが irodori のままか、取得が失敗した時は保存しない", async () => {
    const already = storeWith("irodori");
    const failing = storeWith("aivis");
    const results = [
      await startAndSelectIrodori(rig().install, already.store),
      await startAndSelectIrodori(rig({ free: IRODORI.minFreeBytes - 1 }).install, failing.store),
    ];
    expect({ results: results.map(codeOf), saved: [already.mutations.length, failing.mutations.length] }).toEqual({
      results: ["ok", "tts-install-disk"],
      saved: [0, 0],
    });
  });

  it("tm-install-select: 状態を読むだけでは保存しない", async () => {
    const world = rig({ existing: { [EXECUTABLE]: BINARY_FILE, [MODEL]: MODEL_FILE } });
    const { mutations } = storeWith("aivis");
    const phase = (await world.install.status()).phase;
    expect({ phase, saved: mutations.length }).toEqual({ phase: "ready", saved: 0 });
  });
});
