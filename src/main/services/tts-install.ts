import { IRODORI, IRODORI_MODEL, IRODORI_PLATFORMS, IRODORI_RUNTIMES } from "../../contract/types";
import type {
  Clock,
  DownloadRequest,
  GuardedDownloadPort,
  IrodoriLaunch,
  IrodoriRuntime,
  Result,
  Settings,
  TtsInstallFailure,
  TtsInstallFiles,
  TtsInstallPhase,
  TtsInstallStatus,
  TtsInstalledPaths,
} from "../../contract/types";
import { hasSumsLine } from "../../shared/sha256sums";
import type { EngineLifecycle } from "./engine-lifecycle";
import type { StoreService } from "./store-service";

export interface TtsInstallPlatform {
  readonly platform: string;
  readonly arch: string;
  readonly release: string;
}

export interface TtsInstallPorts {
  readonly platform: TtsInstallPlatform;
  readonly paths: { readonly rootDir: string };
  readonly download: GuardedDownloadPort;
  readonly files: TtsInstallFiles;
  readonly engine: Pick<EngineLifecycle, "stop">;
  notify(status: TtsInstallStatus): void;
  readonly clock: Clock;
}

export interface TtsInstall {
  status(): Promise<TtsInstallStatus>;
  start(): Promise<Result<true, TtsInstallFailure>>;
  cancel(): void;
  remove(): Promise<Result<true, TtsInstallFailure>>;
  launch(settings: Settings): IrodoriLaunch | null;
}

type Outcome = TtsInstallFailure | null;
type Step = () => Promise<Outcome>;

const OK: Result<true, TtsInstallFailure> = { ok: true, value: true };
const refuse = (code: TtsInstallFailure): Result<true, TtsInstallFailure> => ({ ok: false, code });

const snapshot = (phase: TtsInstallPhase, receivedBytes: number, totalBytes: number): TtsInstallStatus => ({
  phase,
  receivedBytes,
  totalBytes,
  failure: null,
  installedPaths: null,
});
const failed = (code: TtsInstallFailure): TtsInstallStatus => ({ ...snapshot("failed", 0, 0), failure: code });

const UNSUPPORTED = snapshot("unsupported", 0, 0);
const ABSENT = snapshot("absent", 0, 0);
const readyAt = (installedPaths: TtsInstalledPaths): TtsInstallStatus => ({ ...snapshot("ready", 0, 0), installedPaths });

const runtimeFor = ({ platform, arch, release }: TtsInstallPlatform): IrodoriRuntime | null => {
  const key = IRODORI_PLATFORMS.find((candidate) => candidate === `${platform}-${arch}`);
  if (key === undefined) return null;
  const supportedOs = platform !== "darwin" || Number.parseInt(release, 10) >= IRODORI.darwinMinMajor;
  return supportedOs ? IRODORI_RUNTIMES[key] : null;
};

export const startAndSelectIrodori = async (
  install: Pick<TtsInstall, "start">,
  store: Pick<StoreService, "snapshot" | "mutate">,
): Promise<Result<true, TtsInstallFailure>> => {
  const result = await install.start();
  if (!result.ok) return result;
  const { settings } = store.snapshot();
  if (settings.voice.engine !== "aivis") return result;
  await store.mutate({ op: "settings.update", settings: { ...settings, voice: { ...settings.voice, engine: "irodori" } } });
  return result;
};

export const createTtsInstall = (ports: TtsInstallPorts): TtsInstall => {
  const { files, download } = ports;
  const runtime = runtimeFor(ports.platform);
  const rootDir = ports.paths.rootDir;
  const runtimeDir = `${rootDir}/${IRODORI.runtimeDir}`;
  const modelDir = `${rootDir}/${IRODORI.modelDir}`;
  const modelPath = `${modelDir}/${IRODORI_MODEL.file}`;
  const partPath = `${modelPath}${IRODORI.partSuffix}`;
  const stagingDir = `${rootDir}/${IRODORI.runtimeDir}.tmp`;
  const sumsPath = `${rootDir}/${IRODORI.runtimeDir}.sums`;
  const archivePath = `${rootDir}/${IRODORI.runtimeDir}.archive`;

  const busyRef: { current: boolean } = { current: false };
  const cancelRef: { current: boolean } = { current: false };
  const liveRef: { current: TtsInstallStatus | null } = { current: null };
  const failureRef: { current: TtsInstallFailure | null } = { current: null };
  const notifiedAtRef: { current: number | null } = { current: null };

  const cancelled = (): boolean => cancelRef.current;

  const readyFor = (target: IrodoriRuntime): TtsInstallStatus => readyAt({ executable: `${runtimeDir}/${target.executable}`, modelPath });

  const emit = (next: TtsInstallStatus, force: boolean): void => {
    const now = ports.clock.now();
    const last = notifiedAtRef.current;
    if (!force && last !== null && now - last < IRODORI.progressMinIntervalMs) return;
    notifiedAtRef.current = now;
    ports.notify(next);
  };

  const report = (phase: TtsInstallPhase, receivedBytes: number, totalBytes: number, force: boolean): void => {
    const next = snapshot(phase, receivedBytes, totalBytes);
    liveRef.current = next;
    emit(next, force);
  };

  const progressOf =
    (phase: TtsInstallPhase, totalBytes: number) =>
    (receivedBytes: number): void =>
      report(phase, receivedBytes, totalBytes, false);

  const status = async (): Promise<TtsInstallStatus> => {
    const live = liveRef.current;
    if (live !== null) return live;
    if (runtime === null) return UNSUPPORTED;
    const present = await Promise.all(runtime.entries.map(({ file }) => files.exists(`${runtimeDir}/${file}`)));
    const modelBytes = await files.size(modelPath);
    if (present.every((exists) => exists) && modelBytes === IRODORI_MODEL.bytes) return readyFor(runtime);
    return failureRef.current === null ? ABSENT : failed(failureRef.current);
  };

  const sequence = async (steps: readonly Step[]): Promise<Outcome> => {
    for (const step of steps) {
      const outcome = cancelRef.current ? "tts-install-cancelled" : await step();
      if (outcome !== null) return outcome;
    }
    return null;
  };

  const transfer = async (request: DownloadRequest, onProgress: (receivedBytes: number) => void): Promise<Outcome> => {
    const result = await download.download(request, onProgress, cancelled);
    return result.ok ? null : result.code;
  };

  const checkSpace: Step = async () => {
    if (!(await files.ensureDir(rootDir))) return "tts-install-disk";
    const free = await files.freeBytes(rootDir);
    return free !== null && free >= IRODORI.minFreeBytes ? null : "tts-install-disk";
  };

  const stopEngine: Step = async () => {
    await ports.engine.stop();
    return null;
  };

  const unpack = async (target: IrodoriRuntime): Promise<Outcome> => {
    await files.remove(stagingDir);
    if (!(await files.ensureDir(stagingDir))) return "tts-install-disk";
    const extracted = await files.extract(archivePath, target.archive, target.entries, stagingDir, IRODORI.maxEntryBytes);
    if (!extracted.ok) return extracted.code;
    if (!(await files.markExecutable(`${stagingDir}/${target.executable}`))) return "tts-install-disk";
    return (await files.rename(stagingDir, runtimeDir)) ? null : "tts-install-disk";
  };

  const fetchRuntime = async (target: IrodoriRuntime): Promise<Outcome> => {
    const sums = await transfer(
      { url: target.sumsUrl, destination: sumsPath, maxBytes: IRODORI.maxSumsBytes, expectedBytes: null, resume: false },
      () => undefined,
    );
    if (sums !== null) return sums;
    const archive = await transfer(
      { url: target.url, destination: archivePath, maxBytes: IRODORI.maxRuntimeBytes, expectedBytes: null, resume: false },
      progressOf("downloading-runtime", target.bytes),
    );
    if (archive !== null) return archive;
    const sumsText = await files.readText(sumsPath, IRODORI.maxSumsBytes);
    const genuine =
      (await files.size(archivePath)) === target.bytes &&
      (await files.sha256(archivePath)) === target.sha256 &&
      sumsText !== null &&
      hasSumsLine(sumsText, target.sha256, target.asset);
    return genuine ? unpack(target) : "tts-install-checksum";
  };

  const installRuntime = async (target: IrodoriRuntime): Promise<Outcome> => {
    const outcome = await fetchRuntime(target);
    await Promise.all([files.remove(sumsPath), files.remove(archivePath), files.remove(stagingDir)]);
    return outcome;
  };

  const heldModelBytes = async (): Promise<number> => {
    const size = (await files.size(partPath)) ?? 0;
    if (size <= IRODORI_MODEL.bytes) return size;
    await files.remove(partPath);
    return 0;
  };

  const fetchModel: Step = async () => {
    if (!(await files.ensureDir(modelDir))) return "tts-install-disk";
    const held = await heldModelBytes();
    if (held === IRODORI_MODEL.bytes) return null;
    report("downloading-model", held, IRODORI_MODEL.bytes, true);
    return transfer(
      { url: IRODORI_MODEL.url, destination: partPath, maxBytes: IRODORI_MODEL.bytes, expectedBytes: IRODORI_MODEL.bytes, resume: held > 0 },
      progressOf("downloading-model", IRODORI_MODEL.bytes),
    );
  };

  const placeModel: Step = async () => {
    report("verifying", IRODORI_MODEL.bytes, IRODORI_MODEL.bytes, true);
    const genuine =
      (await files.size(partPath)) === IRODORI_MODEL.bytes && (await files.sha256(partPath)) === IRODORI_MODEL.sha256;
    if (!genuine) {
      await files.remove(partPath);
      return "tts-install-checksum";
    }
    return (await files.rename(partPath, modelPath)) ? null : "tts-install-disk";
  };

  const exclusive = (task: () => Promise<Result<true, TtsInstallFailure>>): Promise<Result<true, TtsInstallFailure>> => {
    if (busyRef.current) return Promise.resolve(refuse("tts-install-busy"));
    busyRef.current = true;
    return task().finally(() => {
      busyRef.current = false;
      liveRef.current = null;
    });
  };

  const install = async (target: IrodoriRuntime): Promise<Result<true, TtsInstallFailure>> => {
    cancelRef.current = false;
    report("downloading-runtime", 0, target.bytes, true);
    const outcome = await sequence([checkSpace, stopEngine, () => installRuntime(target), fetchModel, placeModel]);
    failureRef.current = outcome;
    emit(outcome === null ? readyFor(target) : failed(outcome), true);
    return outcome === null ? OK : refuse(outcome);
  };

  const start = (): Promise<Result<true, TtsInstallFailure>> =>
    runtime === null ? Promise.resolve(refuse("tts-install-unsupported")) : exclusive(() => install(runtime));

  const erase = async (): Promise<Result<true, TtsInstallFailure>> => {
    await ports.engine.stop();
    const runtimeCleared = await files.remove(runtimeDir);
    const modelCleared = await files.remove(modelDir);
    failureRef.current = runtimeCleared && modelCleared ? null : "tts-install-disk";
    emit(await status(), true);
    return failureRef.current === null ? OK : refuse(failureRef.current);
  };

  const executableFor = (binaryPath: string): string | null => {
    if (binaryPath !== "") return binaryPath;
    return runtime === null ? null : `${runtimeDir}/${runtime.executable}`;
  };

  const launch = (settings: Settings): IrodoriLaunch | null => {
    const { binaryPath, modelPath: customModelPath, voiceFilePath } = settings.voice.irodori;
    const executable = executableFor(binaryPath);
    return executable === null
      ? null
      : { executable, modelPath: customModelPath === "" ? modelPath : customModelPath, voiceFilePath, modelDir };
  };

  return {
    status,
    start,
    cancel: () => {
      cancelRef.current = true;
    },
    remove: () => exclusive(erase),
    launch,
  };
};
