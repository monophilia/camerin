import { open, stat } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import type { ClientRequest, IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { IRODORI, TTS_INSTALL_FAILURES } from "../../contract/types";
import type { DownloadRequest, GuardedDownloadPort, Result, TtsInstallFailure } from "../../contract/types";
import { checkDownloadUrl } from "../../shared/download-url";

export type SendOptions = {
  readonly method: "GET";
  readonly headers: Readonly<Record<string, string>>;
  readonly agent: false;
  readonly signal: AbortSignal;
};

export type SendRequest = (url: URL, options: SendOptions) => ClientRequest;

export type Scheduler = {
  after(ms: number, task: () => void): () => void;
  every(ms: number, task: () => void): () => void;
};

export type GuardedDownloadDeps = {
  readonly request: SendRequest;
  readonly clock: { now(): number };
  readonly scheduler: Scheduler;
  readonly maxRedirects: number;
  readonly connectTimeoutMs: number;
  readonly stallWindowMs: number;
  readonly stallMinBytesPerSec: number;
  readonly cancelPollMs: number;
};

type Outcome = Result<{ readonly bytes: number }, TtsInstallFailure>;

type Transfer = {
  readonly deps: GuardedDownloadDeps;
  readonly request: DownloadRequest;
  readonly control: AbortController;
  readonly onProgress: (receivedBytes: number) => void;
  readonly cancelled: () => boolean;
};

const REDIRECT_STATUSES: readonly number[] = [301, 302, 303, 307, 308];

const DEFAULT_DEPS: GuardedDownloadDeps = {
  request: (url, options) => httpsRequest(url, options),
  clock: { now: () => performance.now() },
  scheduler: {
    after: (ms, task) => {
      const id = setTimeout(task, ms);
      return () => clearTimeout(id);
    },
    every: (ms, task) => {
      const id = setInterval(task, ms);
      return () => clearInterval(id);
    },
  },
  maxRedirects: IRODORI.maxRedirects,
  connectTimeoutMs: IRODORI.connectTimeoutMs,
  stallWindowMs: IRODORI.stallWindowMs,
  stallMinBytesPerSec: IRODORI.stallMinBytesPerSec,
  cancelPollMs: 200,
};

const fail = (code: TtsInstallFailure): Result<never, TtsInstallFailure> => ({ ok: false, code });

const isFailure = (value: unknown): value is TtsInstallFailure => TTS_INSTALL_FAILURES.some((code) => code === value);

const failureOf = (signal: AbortSignal): TtsInstallFailure => (isFailure(signal.reason) ? signal.reason : "tts-install-network");

const sizeOf = (path: string): Promise<number> =>
  stat(path).then(
    (info) => info.size,
    () => 0,
  );

const lengthOf = (header: string | undefined): number | null => (header !== undefined && /^\d+$/.test(header) ? Number(header) : null);

const send = (deps: GuardedDownloadDeps, control: AbortController, url: URL, headers: Readonly<Record<string, string>>): Promise<IncomingMessage> =>
  new Promise((resolve, reject) => {
    const outgoing = deps.request(url, { method: "GET", headers, agent: false, signal: control.signal });
    const stopWaiting = deps.scheduler.after(deps.connectTimeoutMs, () => control.abort("tts-install-network"));
    outgoing.on("response", (response) => {
      stopWaiting();
      resolve(response);
    });
    outgoing.on("error", (error) => {
      stopWaiting();
      reject(error);
    });
    outgoing.end();
  });

const locate = async (
  deps: GuardedDownloadDeps,
  control: AbortController,
  headers: Readonly<Record<string, string>>,
  url: string,
  redirectsLeft: number,
): Promise<Result<IncomingMessage, TtsInstallFailure>> => {
  if (!checkDownloadUrl(url)) return fail("tts-install-forbidden-host");
  const response = await send(deps, control, new URL(url), headers);
  const { statusCode, headers: responseHeaders } = response;
  if (statusCode === undefined || !REDIRECT_STATUSES.includes(statusCode)) return { ok: true, value: response };
  response.destroy();
  const location = responseHeaders.location;
  if (location === undefined) return fail("tts-install-network");
  if (redirectsLeft === 0) return fail("tts-install-forbidden-host");
  const next = URL.canParse(location, url) ? new URL(location, url).href : location;
  return locate(deps, control, headers, next, redirectsLeft - 1);
};

const append = (handle: FileHandle, data: Buffer): Promise<boolean> =>
  handle.writeFile(data).then(
    () => true,
    () => false,
  );

const stream = async (transfer: Transfer, response: IncomingMessage, handle: FileHandle, base: number): Promise<Outcome> => {
  const { deps, request, control, onProgress, cancelled } = transfer;
  const received = { current: base };
  const mark = { current: { at: deps.clock.now(), bytes: base } };
  const stopWatching = deps.scheduler.every(deps.stallWindowMs, () => {
    const now = deps.clock.now();
    const previous = mark.current;
    mark.current = { at: now, bytes: received.current };
    if ((received.current - previous.bytes) * 1000 < deps.stallMinBytesPerSec * (now - previous.at)) control.abort("tts-install-stalled");
  });
  try {
    for await (const chunk of response) {
      const data: Buffer = chunk;
      if (cancelled()) return fail("tts-install-cancelled");
      if (received.current + data.length > request.maxBytes) return fail("tts-install-too-large");
      if (!(await append(handle, data))) return fail("tts-install-disk");
      received.current += data.length;
      onProgress(received.current);
    }
  } finally {
    stopWatching();
  }
  if (control.signal.aborted) return fail(failureOf(control.signal));
  if (request.expectedBytes !== null && received.current !== request.expectedBytes) return fail("tts-install-network");
  return { ok: true, value: { bytes: received.current } };
};

const receive = async (transfer: Transfer, response: IncomingMessage, offset: number): Promise<Outcome> => {
  const { request } = transfer;
  const { statusCode } = response;
  const base = statusCode === 206 ? offset : 0;
  const announced = lengthOf(response.headers["content-length"]);
  const unusable =
    (statusCode !== 200 && statusCode !== 206) || (request.expectedBytes !== null && announced !== null && base + announced !== request.expectedBytes);
  if (unusable) {
    response.destroy();
    return fail("tts-install-network");
  }
  const handle = await open(request.destination, base > 0 ? "a" : "w").catch(() => null);
  if (handle === null) {
    response.destroy();
    return fail("tts-install-disk");
  }
  try {
    return await stream(transfer, response, handle, base);
  } finally {
    await handle.close().catch(() => undefined);
  }
};

const run = async (transfer: Transfer): Promise<Outcome> => {
  const { deps, request, control, cancelled } = transfer;
  if (cancelled()) return fail("tts-install-cancelled");
  const stopPolling = deps.scheduler.every(deps.cancelPollMs, () => {
    if (cancelled()) control.abort("tts-install-cancelled");
  });
  try {
    const offset = request.resume ? await sizeOf(request.destination) : 0;
    const headers = offset > 0 ? { Range: `bytes=${offset}-` } : {};
    const located = await locate(deps, control, headers, request.url, deps.maxRedirects);
    return located.ok ? await receive(transfer, located.value, offset) : located;
  } catch {
    return fail(failureOf(control.signal));
  } finally {
    stopPolling();
  }
};

export const createGuardedDownload = (overrides: Partial<GuardedDownloadDeps> = {}): GuardedDownloadPort => {
  const deps: GuardedDownloadDeps = { ...DEFAULT_DEPS, ...overrides };
  return {
    download: (request, onProgress, cancelled) => run({ deps, request, control: new AbortController(), onProgress, cancelled }),
  };
};
