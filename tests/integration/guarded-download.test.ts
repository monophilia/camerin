import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { DownloadRequest } from "../../src/contract/types";
import { createGuardedDownload } from "../../src/main/adapters/guarded-download";
import type { GuardedDownloadDeps, SendRequest } from "../../src/main/adapters/guarded-download";

type Route = (req: IncomingMessage, res: ServerResponse) => void;

type Rig = {
  readonly seen: string[];
  readonly sentHeaders: string[][];
  readonly deps: Partial<GuardedDownloadDeps>;
};

const closers: (() => Promise<void>)[] = [];
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const tempPath = (name: string): string => {
  const dir = mkdtempSync(join(tmpdir(), "guarded-download-"));
  tempDirs.push(dir);
  return join(dir, name);
};

const bytesOf = (length: number): Buffer => Buffer.from(Array.from({ length }, (_, index) => (index * 7 + 13) % 251));

const sha = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");

const fileSize = (path: string): number | null => (existsSync(path) ? statSync(path).size : null);

const fileSha = (path: string): string | null => (existsSync(path) ? sha(readFileSync(path)) : null);

const full =
  (body: Buffer): Route =>
  (_req, res) => {
    res.writeHead(200, { "content-length": String(body.length) });
    res.end(body);
  };

const chunked =
  (body: Buffer): Route =>
  (_req, res) => {
    res.writeHead(200);
    res.end(body);
  };

const redirect =
  (location: string, status = 302): Route =>
  (_req, res) => {
    res.writeHead(status, { location });
    res.end();
  };

const notFound: Route = (_req, res) => {
  res.writeHead(404);
  res.end();
};

const cutAfter =
  (announced: number, sent: number): Route =>
  (_req, res) => {
    res.writeHead(200, { "content-length": String(announced) });
    res.write(bytesOf(sent), () => res.socket?.destroy());
  };

const stallsAfter =
  (announced: number, sent: number): Route =>
  (_req, res) => {
    res.writeHead(200, { "content-length": String(announced) });
    res.write(bytesOf(sent));
  };

const silent: Route = () => undefined;

const rangeAware =
  (source: Buffer, seenRange: string[]): Route =>
  (req, res) => {
    const range = req.headers.range;
    seenRange.push(range ?? "");
    const start = Number(/^bytes=(\d+)-$/.exec(range ?? "")?.[1] ?? 0);
    res.writeHead(start > 0 ? 206 : 200, {
      "content-length": String(source.length - start),
      "content-range": `bytes ${start}-${source.length - 1}/${source.length}`,
    });
    res.end(source.subarray(start));
  };

const portOf = (address: ReturnType<ReturnType<typeof createServer>["address"]>): number =>
  typeof address === "object" && address !== null ? address.port : 0;

const serve = async (routes: Readonly<Record<string, Route>>): Promise<Rig> => {
  const server = createServer((req, res) => {
    const route = routes[`${req.headers["x-original-host"]}${req.url}`] ?? notFound;
    route(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = portOf(server.address());
  closers.push(
    () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  );
  const seen: string[] = [];
  const sentHeaders: string[][] = [];
  const request: SendRequest = (url, options) => {
    seen.push(url.href);
    sentHeaders.push(Object.keys(options.headers));
    return httpRequest({
      method: options.method,
      signal: options.signal,
      host: "127.0.0.1",
      port,
      path: `${url.pathname}${url.search}`,
      headers: { ...options.headers, "x-original-host": url.hostname },
    });
  };
  return { seen, sentHeaders, deps: { request } };
};

type Wanted = Pick<DownloadRequest, "url" | "destination"> & Partial<DownloadRequest>;

type Extra = { readonly deps?: Partial<GuardedDownloadDeps>; readonly cancelWhen?: (progress: readonly number[]) => boolean };

const fetchTo = async (rig: Rig, wanted: Wanted, extra: Extra = {}) => {
  const progress: number[] = [];
  const result = await createGuardedDownload({ ...rig.deps, ...extra.deps }).download(
    { maxBytes: 1_000_000, expectedBytes: null, resume: false, ...wanted },
    (received) => progress.push(received),
    () => extra.cancelWhen?.(progress) ?? false,
  );
  return { result, progress };
};

describe("createGuardedDownload", () => {
  it("ti-download-plain: 本体を destination へ書き、進み具合を伝え、バイト数を返す。資格情報の類いは送らない", async () => {
    const rig = await serve({ "huggingface.co/model.gguf": full(bytesOf(4096)) });
    const destination = tempPath("model.gguf");

    const { result, progress } = await fetchTo(rig, {
      url: "https://huggingface.co/model.gguf",
      destination,
      maxBytes: 4096,
      expectedBytes: 4096,
    });

    expect({ result, file: fileSize(destination), lastProgress: progress.at(-1) }).toEqual({
      result: { ok: true, value: { bytes: 4096 } },
      file: 4096,
      lastProgress: 4096,
    });
    expect(rig.sentHeaders).toEqual([[]]);
  });

  it("ti-download-redirect: github.com からの 302 を release-assets.githubusercontent.com へ自分で追い、要求した宛先を順に記録する", async () => {
    const rig = await serve({
      "github.com/releases/a.zip": redirect("https://release-assets.githubusercontent.com/obj/a.zip"),
      "release-assets.githubusercontent.com/obj/a.zip": full(bytesOf(64)),
    });
    const destination = tempPath("a.zip");

    const { result } = await fetchTo(rig, { url: "https://github.com/releases/a.zip", destination });

    const requestedHosts = rig.seen.map((url) => new URL(url).hostname);
    expect(requestedHosts).toEqual(["github.com", "release-assets.githubusercontent.com"]);
    expect(result).toEqual({ ok: true, value: { bytes: 64 } });
  });

  it("ti-download-forbidden: 許していないホストへの 302、http への 302、6 回目のリダイレクトは tts-install-forbidden-host で、その宛先へは要求しない", async () => {
    const evil = "https://evil.example.com/x";
    const plain = "http://github.com/x";
    const hop = (index: number): string => `https://github.com/hop/${index}`;
    const rig = await serve({
      "github.com/to-evil": redirect(evil),
      "github.com/to-http": redirect(plain),
      ...Object.fromEntries(Array.from({ length: 6 }, (_, index) => [`github.com/hop/${index}`, redirect(hop(index + 1))])),
    });
    const urls = ["https://github.com/to-evil", "https://github.com/to-http", hop(0)];

    const codes = [];
    for (const url of urls) {
      const { result } = await fetchTo(rig, { url, destination: tempPath("f") });
      codes.push(result.ok ? "ok" : result.code);
    }

    const requestedForbidden = rig.seen.filter((url) => [evil, plain, hop(6)].includes(url)).length;
    expect({ codes, requestedForbidden }).toEqual({
      codes: ["tts-install-forbidden-host", "tts-install-forbidden-host", "tts-install-forbidden-host"],
      requestedForbidden: 0,
    });
  });

  it.each([
    { name: "http", url: "http://github.com/x" },
    { name: "許していないホスト", url: "https://evil.example.com/x" },
    { name: "URL として読めない", url: "not a url" },
  ])("ti-download-forbidden: 最初の宛先が $name の時は、何も要求せず tts-install-forbidden-host", async ({ url }) => {
    const rig = await serve({});

    const { result } = await fetchTo(rig, { url, destination: tempPath("f") });

    expect({ result, requests: rig.seen.length }).toEqual({ result: { ok: false, code: "tts-install-forbidden-host" }, requests: 0 });
  });

  it("ti-download-resume: 先頭の 1000 バイトが在る時は Range を送って 206 の続きを追記し、200 が返った時は先頭から書き直す", async () => {
    const source = bytesOf(3000);
    const seenRange: string[] = [];
    const rig = await serve({ "huggingface.co/ranged": rangeAware(source, seenRange), "huggingface.co/whole": full(source) });
    const destinationA = tempPath("a");
    const destinationB = tempPath("b");
    writeFileSync(destinationA, source.subarray(0, 1000));
    writeFileSync(destinationB, source.subarray(0, 1000));
    const resumed = { maxBytes: 3000, expectedBytes: 3000, resume: true };

    const ranged = await fetchTo(rig, { url: "https://huggingface.co/ranged", destination: destinationA, ...resumed });
    await fetchTo(rig, { url: "https://huggingface.co/whole", destination: destinationB, ...resumed });

    expect({ range: seenRange[0], same206: fileSha(destinationA) === sha(source), same200: fileSha(destinationB) === sha(source) }).toEqual({
      range: "bytes=1000-",
      same206: true,
      same200: true,
    });
    expect({ result: ranged.result, lastProgress: ranged.progress.at(-1) }).toEqual({ result: { ok: true, value: { bytes: 3000 } }, lastProgress: 3000 });
  });

  it("ti-download-resume: resume が false なら destination が在っても Range を送らず、先頭から書き直す", async () => {
    const source = bytesOf(200);
    const seenRange: string[] = [];
    const rig = await serve({ "huggingface.co/ranged": rangeAware(source, seenRange) });
    const destination = tempPath("a");
    writeFileSync(destination, source.subarray(0, 50));

    await fetchTo(rig, { url: "https://huggingface.co/ranged", destination, resume: false });

    expect({ range: seenRange, same: fileSha(destination) === sha(source) }).toEqual({ range: [""], same: true });
  });

  it("ti-download-limits: 上限ちょうどの本体は受け、1 バイト超える本体は too-large、HTTP 404・途中で切れた接続・想定と違う大きさは network", async () => {
    const rig = await serve({
      "github.com/limit": full(bytesOf(64)),
      "github.com/over": full(bytesOf(65)),
      "github.com/missing": notFound,
      "github.com/cut": cutAfter(100, 10),
      "github.com/wrong": full(bytesOf(64)),
    });
    const get = async (path: string, extra: Partial<DownloadRequest> = {}) =>
      (await fetchTo(rig, { url: `https://github.com/${path}`, destination: tempPath(path), maxBytes: 64, ...extra })).result;

    const atLimit = await get("limit");
    const over = await get("over");
    const missing = await get("missing");
    const cut = await get("cut", { maxBytes: 1000 });
    const wrongLength = await get("wrong", { expectedBytes: 65 });

    expect([atLimit.ok, over, missing, cut, wrongLength]).toEqual([
      true,
      { ok: false, code: "tts-install-too-large" },
      { ok: false, code: "tts-install-network" },
      { ok: false, code: "tts-install-network" },
      { ok: false, code: "tts-install-network" },
    ]);
  });

  it("ti-download-limits: 上限を超える本体は、上限までを destination に残して止める", async () => {
    const rig = await serve({ "github.com/over": full(bytesOf(200)) });
    const destination = tempPath("over");

    const { result } = await fetchTo(rig, { url: "https://github.com/over", destination, maxBytes: 64 });

    expect({ result, withinLimit: (fileSize(destination) ?? 0) <= 64 }).toEqual({
      result: { ok: false, code: "tts-install-too-large" },
      withinLimit: true,
    });
  });

  it.each([
    { name: "Content-Length の無い本体の大きさが想定と違う", route: chunked(bytesOf(63)), deps: {}, expectedBytes: 64 },
    { name: "応答が始まらない", route: silent, deps: { connectTimeoutMs: 50 }, expectedBytes: null },
    { name: "Location の無い 302", route: (_req: IncomingMessage, res: ServerResponse) => res.writeHead(302).end(), deps: {}, expectedBytes: null },
  ])("ti-download-limits: $name 時は tts-install-network", async ({ route, deps, expectedBytes }) => {
    const rig = await serve({ "github.com/x": route });

    const { result } = await fetchTo(rig, { url: "https://github.com/x", destination: tempPath("x"), expectedBytes }, { deps });

    expect(result).toEqual({ ok: false, code: "tts-install-network" });
  });

  it("ti-download-limits: destination に書けない時は tts-install-disk", async () => {
    const rig = await serve({ "github.com/x": full(bytesOf(64)) });

    const { result } = await fetchTo(rig, { url: "https://github.com/x", destination: join(tempPath("missing-dir"), "no", "x") });

    expect(result).toEqual({ ok: false, code: "tts-install-disk" });
  });

  it("ti-download-stall-cancel: 送るのをやめるサーバーは停滞の窓で stalled、cancelled が true になると cancelled で、書いた分は残る", async () => {
    const rig = await serve({ "github.com/hang": stallsAfter(10000, 100) });
    const stalledDestination = tempPath("stalled");
    const cancelledDestination = tempPath("cancelled");

    const stalled = await fetchTo(
      rig,
      { url: "https://github.com/hang", destination: stalledDestination },
      { deps: { stallWindowMs: 300, stallMinBytesPerSec: 1024 } },
    );
    const cancelled = await fetchTo(
      rig,
      { url: "https://github.com/hang", destination: cancelledDestination },
      { deps: { cancelPollMs: 20 }, cancelWhen: (progress) => progress.length > 0 },
    );

    expect({ stalled: stalled.result, cancelled: cancelled.result, kept: (fileSize(cancelledDestination) ?? 0) > 0 }).toEqual({
      stalled: { ok: false, code: "tts-install-stalled" },
      cancelled: { ok: false, code: "tts-install-cancelled" },
      kept: true,
    });
    expect(fileSize(stalledDestination)).toBe(100);
  });

  it("ti-download-stall-cancel: 取り消しが始まる前から true なら、何も要求せず cancelled", async () => {
    const rig = await serve({ "github.com/x": full(bytesOf(64)) });

    const { result } = await fetchTo(rig, { url: "https://github.com/x", destination: tempPath("x") }, { cancelWhen: () => true });

    expect({ result, requests: rig.seen.length }).toEqual({ result: { ok: false, code: "tts-install-cancelled" }, requests: 0 });
  });

  it("ti-download-relative: Location が相対の URL の時は、いまの URL を基に絶対の URL にしてから追う", async () => {
    const rig = await serve({
      "github.com/start": redirect("/next/file.zip"),
      "github.com/next/file.zip": full(bytesOf(64)),
    });

    const { result } = await fetchTo(rig, { url: "https://github.com/start", destination: tempPath("file.zip") });

    expect(rig.seen[1]).toBe("https://github.com/next/file.zip");
    expect(result).toEqual({ ok: true, value: { bytes: 64 } });
  });
});
