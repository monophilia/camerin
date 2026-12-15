import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { prebuildVoice } from "../../scripts/prebuild-voice";
import { ASSET_PATHS, FIXED_LINES, TTS } from "../../src/contract/types";
import { createAivisEngine } from "../../src/main/adapters/aivis-engine";
import { spawnEngine } from "../../src/main/adapters/engine-process";
import { createVoiceFiles } from "../../src/main/adapters/voice-files";
import { observeFileSyncs } from "../helpers/file-sync";

type AudioQueryMode = "ok" | "status-500" | "hang";

type FakeEngine = {
  readonly url: string;
  readonly calls: string[];
  readonly audioQueries: URLSearchParams[];
  readonly syntheses: { readonly params: URLSearchParams; readonly body: string }[];
  close(): Promise<void>;
};

const QUERY_JSON = JSON.stringify({ accent_phrases: [], speedScale: 1, outputSamplingRate: 44100 });
const WAV = Uint8Array.from([0x52, 0x49, 0x46, 0x46]);
const SPEAKERS = [
  { name: "A", speaker_uuid: "u1", styles: [{ name: "ノーマル", id: 10, type: "talk" }, { name: "喜び", id: 11, type: "talk" }], version: "1.0.0" },
  { name: "B", speaker_uuid: "u2", styles: [{ name: "ノーマル", id: 20, type: "talk" }], version: "1.0.0" },
];
const REQUEST = { text: "こんにちは", speakerStyleId: 10 };

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

const makeDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "character-room-aivis-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
};

const respond = (res: ServerResponse, status: number, contentType: string, body: string | Uint8Array): void => {
  res.writeHead(status, { "content-type": contentType });
  res.end(body);
};

const audioQueryResponders: Readonly<Record<AudioQueryMode, (res: ServerResponse) => void>> = {
  ok: (res) => respond(res, 200, "application/json", QUERY_JSON),
  "status-500": (res) => respond(res, 500, "text/plain", "internal error"),
  hang: () => undefined,
};

const startFakeEngine = async (audioQuery: AudioQueryMode = "ok"): Promise<FakeEngine> => {
  const calls: string[] = [];
  const audioQueries: URLSearchParams[] = [];
  const syntheses: { readonly params: URLSearchParams; readonly body: string }[] = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const route = `${req.method} ${url.pathname}`;
    const body = await text(req).catch(() => "");
    calls.push(route);
    switch (route) {
      case "GET /version":
        return respond(res, 200, "application/json", '"1.0.0"');
      case "GET /speakers":
        return respond(res, 200, "application/json", JSON.stringify(SPEAKERS));
      case "POST /audio_query":
        audioQueries.push(url.searchParams);
        return audioQueryResponders[audioQuery](res);
      case "POST /synthesis":
        syntheses.push({ params: url.searchParams, body });
        return respond(res, 200, "audio/wav", WAV);
      default:
        return respond(res, 404, "text/plain", "not found");
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("偽のエンジンの待ち受けに失敗");
  const close = (): Promise<void> => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(() => resolve()));
  };
  onTestFinished(close);
  return { url: `http://127.0.0.1:${address.port}`, calls, audioQueries, syntheses, close };
};

const closedEngineUrl = async (): Promise<string> => {
  const fake = await startFakeEngine();
  await fake.close();
  return fake.url;
};

describe("createAivisEngine", () => {
  it("ts-aivis-synthesize: audio_query の応答を synthesis に渡し、WAV を返す", async () => {
    const fake = await startFakeEngine();
    const engine = createAivisEngine(fake.url, 5000);

    const healthy = await engine.health();
    const result = await engine.synthesize(REQUEST);

    expect([result.ok && result.value.wav.length, fake.calls]).toEqual([4, ["GET /version", "POST /audio_query", "POST /synthesis"]]);
    expect(result).toEqual({ ok: true, value: { wav: WAV, timeline: null } });
    expect([engine.id, healthy]).toEqual(["aivis", true]);
    expect(fake.audioQueries.map((params) => [params.get("text"), params.get("speaker")])).toEqual([[REQUEST.text, "10"]]);
    expect(fake.syntheses.map(({ params, body }) => [params.get("speaker"), body])).toEqual([["10", QUERY_JSON]]);
  });

  it("ts-aivis-synthesize: listStyleIds は speakers の全スタイルの ID を集める", async () => {
    const fake = await startFakeEngine();
    const engine = createAivisEngine(fake.url, 5000);

    expect(await engine.listStyleIds()).toEqual({ ok: true, value: [10, 11, 20] });
    expect(fake.calls).toEqual(["GET /speakers"]);
  });

  it("ts-aivis-synthesize: 応答が無い間の health は false", async () => {
    const engine = createAivisEngine(await closedEngineUrl(), 5000);

    expect(await engine.health()).toBe(false);
  });

  it.each([
    { name: "エンジンが 500 を返す", engineUrl: async () => (await startFakeEngine("status-500")).url },
    { name: "エンジンに接続できない", engineUrl: closedEngineUrl },
  ])("ts-aivis-http-error: $name と tts-http-error", async ({ engineUrl }) => {
    const engine = createAivisEngine(await engineUrl(), 5000);

    expect(await engine.synthesize(REQUEST)).toEqual({ ok: false, code: "tts-http-error" });
  });

  it("ts-aivis-timeout: 応答が requestTimeoutMs を過ぎると tts-timeout", async () => {
    const fake = await startFakeEngine("hang");
    const slowEngine = createAivisEngine(fake.url, 50);

    expect(await slowEngine.synthesize(REQUEST)).toEqual({ ok: false, code: "tts-timeout" });
  });

  it("ts-aivis-too-long: 400 文字は合成し、401 文字は tts-text-too-long でエンジンを呼ばない", async () => {
    const fake = await startFakeEngine();
    const engine = createAivisEngine(fake.url, 5000);

    const atLimit = await engine.synthesize({ text: "あ".repeat(TTS.maxTextChars), speakerStyleId: 10 });
    const callsBefore = fake.calls.length;
    const overLimit = await engine.synthesize({ text: "あ".repeat(TTS.maxTextChars + 1), speakerStyleId: 10 });
    const callsForOver = fake.calls.length - callsBefore;

    expect([atLimit.ok, overLimit, callsForOver]).toEqual([true, { ok: false, code: "tts-text-too-long" }, 0]);
  });
});

describe("spawnEngine", () => {
  it("ts-engine-proc-missing: 無いパスの起動は tts-engine-missing", () => {
    expect(spawnEngine("/none/run", [])).toEqual({ ok: false, code: "tts-engine-missing" });
  });

  it.each([
    { name: "SIGTERM で止まる", ignoreTerm: false },
    { name: "SIGTERM を無視する子は、猶予の後の SIGKILL で止まる", ignoreTerm: true },
  ])("ts-engine-proc-stop: $name", async ({ ignoreTerm }) => {
    const dir = await makeDir();
    const script = join(dir, "child.mjs");
    const pidFile = join(dir, "pid");
    await writeFile(
      script,
      [
        'import { writeFileSync } from "node:fs";',
        ignoreTerm ? 'process.on("SIGTERM", () => {});' : "",
        "setInterval(() => {}, 1000);",
        "writeFileSync(process.argv[2], String(process.pid));",
      ].join("\n"),
    );
    const spawned = spawnEngine(process.execPath, [script, pidFile]);
    if (!spawned.ok) throw new Error("子プロセスを起動できなかった");
    onTestFinished(() => spawned.value.stop(0));
    const pid = Number(await vi.waitFor(() => readFile(pidFile, "utf8"), { timeout: 5000, interval: 20 }));

    await spawned.value.stop(200);

    expect(() => process.kill(pid, 0)).toThrow();
  });
});

describe("createVoiceFiles", () => {
  it("ts-voice-files: 形の合わない manifest はエントリ 0 件、キャッシュは書いた WAV を読み戻せる", async () => {
    const assetRoot = await makeDir();
    const cacheDir = join(await makeDir(), "voice-cache");
    await mkdir(join(assetRoot, "voice"), { recursive: true });
    const misshapen = { version: 1, engine: "aivis", entries: [{ lineId: "no-such-line", textSha256: "x", speakerStyleId: 1, file: "voice/x.wav" }] };
    await writeFile(join(assetRoot, ASSET_PATHS.voiceManifest), JSON.stringify(misshapen));
    const files = createVoiceFiles(assetRoot, cacheDir);
    const key = "greet-morning:10";
    const wav = Uint8Array.from([1, 2, 3, 4]);

    expect(await files.readCache(key)).toBeNull();
    await files.writeCache(key, wav);
    await files.writeCache("../../outside", wav);

    expect([(await files.manifest()).entries.length, await files.readCache(key)]).toEqual([0, wav]);
    expect((await readdir(cacheDir)).toSorted()).toEqual([`${sha256(key)}.wav`, `${sha256("../../outside")}.wav`].toSorted());
  });

  it("ts-voice-files-durable: キャッシュの書き込みは、一時ファイルを同期（fsync）してから置き換える", async () => {
    const cacheDir = join(await makeDir(), "voice-cache");
    await mkdir(cacheDir);
    const listings = await observeFileSyncs(cacheDir);
    const files = createVoiceFiles(await makeDir(), cacheDir);
    const key = "greet-morning:10";
    const wav = Uint8Array.from([1, 2, 3, 4]);

    await files.writeCache(key, wav);

    expect(listings).toHaveLength(1);
    expect(listings[0]?.some((name) => name.startsWith(`${sha256(key)}.wav.`) && name.endsWith(".tmp"))).toBe(true);
    expect(listings[0]).not.toContain(`${sha256(key)}.wav`);
    expect(await readdir(cacheDir)).toEqual([`${sha256(key)}.wav`]);
    expect(await files.readCache(key)).toEqual(wav);
  });

  it.each([
    { name: "JSON として読めない", content: "{not json" },
    { name: "manifest が無い", content: null },
  ])("ts-voice-files: $name manifest はエントリ 0 件", async ({ content }) => {
    const assetRoot = await makeDir();
    await mkdir(join(assetRoot, "voice"), { recursive: true });
    if (content !== null) await writeFile(join(assetRoot, ASSET_PATHS.voiceManifest), content);

    expect((await createVoiceFiles(assetRoot, await makeDir()).manifest()).entries).toEqual([]);
  });

  it("ts-voice-files: 形の合う manifest を読み、事前生成の音声は voice/ の下だけ読む", async () => {
    const base = await makeDir();
    const assetRoot = join(base, "assets");
    const wav = Uint8Array.from([9, 8, 7]);
    const manifest = { version: 1, engine: "aivis", entries: [{ lineId: "tap-1", textSha256: sha256(FIXED_LINES["tap-1"].text), speakerStyleId: 10, file: "voice/tap-1.wav" }] };
    await mkdir(join(assetRoot, "voice"), { recursive: true });
    await mkdir(join(assetRoot, "models"), { recursive: true });
    await writeFile(join(assetRoot, ASSET_PATHS.voiceManifest), JSON.stringify(manifest));
    await writeFile(join(assetRoot, "voice", "tap-1.wav"), wav);
    await writeFile(join(assetRoot, "models", "other.bin"), wav);
    await writeFile(join(base, "outside.wav"), wav);
    const files = createVoiceFiles(assetRoot, await makeDir());

    expect((await files.manifest()).entries).toEqual(manifest.entries);
    expect([
      await files.readPrebuilt("voice/tap-1.wav"),
      await files.readPrebuilt("voice/missing.wav"),
      await files.readPrebuilt("voice/../models/other.bin"),
      await files.readPrebuilt("../outside.wav"),
      await files.readPrebuilt(join(base, "outside.wav")),
    ]).toEqual([wav, null, null, null, null]);
  });
});

describe("prebuildVoice", () => {
  const lineIds = Object.keys(FIXED_LINES);
  const lines = Object.values(FIXED_LINES);

  it("ts-prebuild-voice: 定型セリフを合成して <lineId>.wav と manifest を書き、voice-files が読み戻せる", async () => {
    const fake = await startFakeEngine();
    const assetRoot = await makeDir();

    const result = await prebuildVoice({ baseUrl: fake.url, styleId: 10, assetRoot });

    const files = createVoiceFiles(assetRoot, await makeDir());
    const entries = lineIds.map((lineId, index) => ({ lineId, textSha256: sha256(lines[index]?.text ?? ""), speakerStyleId: 10, file: `voice/${lineId}.wav` }));
    expect(result.ok).toBe(true);
    expect((await files.manifest()).entries).toEqual(entries);
    expect(await Promise.all(entries.map((entry) => files.readPrebuilt(entry.file)))).toEqual(entries.map(() => WAV));
    expect(fake.calls[0]).toBe("GET /version");
    expect(fake.audioQueries.map((params) => [params.get("text"), params.get("speaker")])).toEqual(lines.map((line) => [line.text, "10"]));
  });

  it("ts-prebuild-voice: エンジンが応答しなければ engine-unreachable で、何も書かない", async () => {
    const assetRoot = await makeDir();

    const result = await prebuildVoice({ baseUrl: await closedEngineUrl(), styleId: 10, assetRoot });

    expect([result, await readdir(assetRoot)]).toEqual([{ ok: false, code: "engine-unreachable" }, []]);
  });

  it("ts-prebuild-voice: 合成に失敗したら synthesis-failed で、何も書かない", async () => {
    const fake = await startFakeEngine("status-500");
    const assetRoot = await makeDir();

    const result = await prebuildVoice({ baseUrl: fake.url, styleId: 10, assetRoot });

    expect([result, await readdir(assetRoot)]).toEqual([{ ok: false, code: "synthesis-failed" }, []]);
  });
});
