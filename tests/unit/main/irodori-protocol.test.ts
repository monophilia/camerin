import { describe, expect, it } from "vitest";
import { IRODORI } from "../../../src/contract/types";
import type { IrodoriLaunch, IrodoriWorkerMessage } from "../../../src/contract/types";
import {
  createSynthesis,
  parseWorkerLine,
  synthesizeLine,
  wavFromPcm,
  workerArgs,
} from "../../../src/main/services/irodori-protocol";
import type { SynthesisState } from "../../../src/main/services/irodori-protocol";

const pcmBase64 = (...values: number[]): string => btoa(String.fromCharCode(...values));

const speechReady = JSON.stringify({
  type: "ready",
  protocol: 4,
  version: "0.18.1",
  defaults: {},
  model: {
    name: "Irodori-TTS-v5-Small-MF",
    architecture: "irodori-tts",
    sample_rate: 48000,
    incremental: false,
    languages: ["ja"],
    voices: [{ name: "none", language: "", gender: "", description: "speaks without a reference recording" }],
    voice_files: true,
    max_text_tokens: 1024,
    options: [{ name: "voice", type: "string", required: true, steers: true, choices: ["none"] }],
  },
});

const icpuReady = JSON.stringify({
  type: "ready",
  protocol: 4,
  model: { name: "Irodori-TTS-v5-Small-MF", sample_rate: 48000, voices: [{ name: "none" }] },
});

const oldProtocolReady = JSON.stringify({ type: "ready", protocol: 3, model: { sample_rate: 48000 } });

const chunk = (id: string, seq: number, ...values: number[]): IrodoriWorkerMessage => ({
  type: "chunk",
  id,
  seq,
  pcm: Uint8Array.of(...values),
});

const end = (id: string, samples: number): IrodoriWorkerMessage => ({ type: "end", id, samples });

const failure = (id: string): IrodoriWorkerMessage => ({ type: "error", id, code: "invalid-request" });

const feed = (start: SynthesisState, ...messages: readonly IrodoriWorkerMessage[]): SynthesisState =>
  messages.reduce((state, message) => (state.state === "pending" ? state.accept(message) : state), start);

const wavOf = (state: SynthesisState): Uint8Array => (state.state === "done" ? state.wav : new Uint8Array(0));

const codeOf = (state: SynthesisState): string => (state.state === "failed" ? state.code : state.state);

const viewOf = (wav: Uint8Array): DataView => new DataView(wav.buffer, wav.byteOffset, wav.byteLength);

const text = (wav: Uint8Array, offset: number, length: number): string =>
  String.fromCharCode(...wav.slice(offset, offset + length));

const noVoice: IrodoriLaunch = { executable: "/speech", modelPath: "/m.gguf", voiceFilePath: "", modelDir: "/models" };
const withVoice: IrodoriLaunch = { ...noVoice, voiceFilePath: "/v.voice.gguf" };

describe("irodori-protocol", () => {
  it("tm-proto-ready: speech.cpp と irodori-cpu の ready の行から protocol 4 と sampleRate 48000 を読み、protocol の違いは隠さない", () => {
    expect([parseWorkerLine(speechReady), parseWorkerLine(icpuReady)]).toEqual([
      { type: "ready", protocol: 4, sampleRate: 48000 },
      { type: "ready", protocol: 4, sampleRate: 48000 },
    ]);
    expect(parseWorkerLine(oldProtocolReady)).toEqual({ type: "ready", protocol: 3, sampleRate: 48000 });
  });

  it("tm-proto-lines: chunk・progress・end・error・fatal を写し、irodori-cpu の end の余分な欄は無視し、知らない type は other", () => {
    const parsed = [
      JSON.stringify({ type: "chunk", id: "a", seq: 0, pcm: pcmBase64(1, 2, 3, 4) }),
      JSON.stringify({ type: "progress", id: "a", done: 1 }),
      JSON.stringify({ type: "end", id: "a", seed: 7, samples: 2, stop: "complete" }),
      JSON.stringify({ type: "end", id: "a", seed: 7, samples: 2, frames: 3, stop: "complete" }),
      JSON.stringify({ type: "error", id: "a", error: { code: "invalid-request" } }),
      JSON.stringify({ type: "fatal", error: { code: "model-load-failed" } }),
      JSON.stringify({ type: "log", message: "loading" }),
    ].map((line) => parseWorkerLine(line));

    expect(parsed.map((message) => message?.type)).toEqual(["chunk", "progress", "end", "end", "error", "fatal", "other"]);
    expect(parsed).toEqual([
      { type: "chunk", id: "a", seq: 0, pcm: Uint8Array.of(1, 2, 3, 4) },
      { type: "progress", id: "a" },
      { type: "end", id: "a", samples: 2 },
      { type: "end", id: "a", samples: 2 },
      { type: "error", id: "a", code: "invalid-request" },
      { type: "fatal", code: "model-load-failed" },
      { type: "other" },
    ]);
  });

  it("tm-proto-bad-line: JSON でない行・配列の行・type の無い行、読めない欄を持つ既知の type の行は null", () => {
    expect([parseWorkerLine("loading…"), parseWorkerLine("[1]"), parseWorkerLine("{}")]).toEqual([null, null, null]);

    const unreadable = [
      "7",
      "null",
      '{"type":1}',
      JSON.stringify({ type: "chunk", id: "a", seq: 0, pcm: "***" }),
      JSON.stringify({ type: "chunk", id: "a", pcm: pcmBase64(1, 2) }),
      JSON.stringify({ type: "ready", protocol: 4 }),
      JSON.stringify({ type: "end", id: "a", samples: "2" }),
      JSON.stringify({ type: "error", id: "a" }),
      JSON.stringify({ type: "fatal" }),
    ];
    expect(unreadable.map((line) => parseWorkerLine(line))).toEqual(unreadable.map(() => null));
  });

  it("tm-proto-args: 引数は worker とモデルで、声のファイルが在る時だけ --add-voice room=パスが続き、合成の行の voice は styleCustom なら room、それ以外は none", () => {
    expect([
      workerArgs(noVoice),
      workerArgs(withVoice),
      JSON.parse(synthesizeLine("1", "や", 1)).voice,
      JSON.parse(synthesizeLine("2", "や", 0)).voice,
    ]).toEqual([
      ["worker", "/m.gguf"],
      ["worker", "/m.gguf", "--add-voice", "room=/v.voice.gguf"],
      "room",
      "none",
    ]);
    expect(JSON.parse(synthesizeLine("3", "や", IRODORI.styleNone + 5)).voice).toBe("none");
  });

  it("tm-proto-args: 合成の行は、改行を含む本文でも 1 行の JSON で、type・id・text・voice を持つ", () => {
    const line = synthesizeLine("9", "あ\nい", IRODORI.styleCustom);

    expect(line.includes("\n")).toBe(false);
    expect(JSON.parse(line)).toEqual({ type: "synthesize", id: "9", text: "あ\nい", voice: "room" });
  });

  it("tm-proto-wav: 2 つの chunk と end から、44 バイトのヘッダと seq の順につないだ PCM の WAVE ができる", () => {
    const wav = wavOf(feed(createSynthesis("1"), chunk("1", 0, 1, 2, 3, 4), chunk("1", 1, 5, 6, 7, 8), end("1", 4)));
    const view = viewOf(wav);

    expect({
      riff: text(wav, 0, 4),
      wave: text(wav, 8, 4),
      channels: view.getUint16(22, true),
      rate: view.getUint32(24, true),
      bits: view.getUint16(34, true),
      dataBytes: view.getUint32(40, true),
      total: wav.length,
    }).toEqual({ riff: "RIFF", wave: "WAVE", channels: 1, rate: 48000, bits: 16, dataBytes: 8, total: 52 });
    expect({
      riffSize: view.getUint32(4, true),
      fmt: text(wav, 12, 4),
      fmtSize: view.getUint32(16, true),
      format: view.getUint16(20, true),
      byteRate: view.getUint32(28, true),
      blockAlign: view.getUint16(32, true),
      data: text(wav, 36, 4),
      pcm: Array.from(wav.slice(44)),
    }).toEqual({
      riffSize: 44,
      fmt: "fmt ",
      fmtSize: 16,
      format: 1,
      byteRate: 96000,
      blockAlign: 2,
      data: "data",
      pcm: [1, 2, 3, 4, 5, 6, 7, 8],
    });
  });

  it("tm-proto-wav: wavFromPcm は渡された sampleRate をヘッダへ書く", () => {
    const wav = wavFromPcm(Uint8Array.of(1, 2), 24000);
    const view = viewOf(wav);

    expect({ rate: view.getUint32(24, true), byteRate: view.getUint32(28, true), total: wav.length }).toEqual({
      rate: 24000,
      byteRate: 48000,
      total: 46,
    });
  });

  it("tm-proto-synth-errors: seq の飛び・samples と PCM の不一致・PCM が 0 バイトの end・error の行は tts-worker-failed で、別の id の行は状態を変えない", () => {
    const scenarios: readonly (readonly IrodoriWorkerMessage[])[] = [
      [chunk("1", 0, 1, 2), chunk("1", 2, 3, 4)],
      [chunk("1", 0, 1, 2, 3, 4), end("1", 3)],
      [end("1", 0)],
      [chunk("1", 0, 1, 2), failure("1")],
    ];
    const codes = scenarios.map((messages) => codeOf(feed(createSynthesis("1"), ...messages)));

    const own = feed(createSynthesis("1"), chunk("1", 0, 1, 2));
    const afterOthers = feed(own, chunk("2", 5, 9, 9), { type: "progress", id: "2" }, end("2", 0), failure("2"));

    expect({ codes, otherId: afterOthers.state }).toEqual({
      codes: ["tts-worker-failed", "tts-worker-failed", "tts-worker-failed", "tts-worker-failed"],
      otherId: "pending",
    });
    expect(codeOf(feed(afterOthers, chunk("1", 1, 3, 4), end("1", 2)))).toBe("done");
  });

  it("tm-proto-synth-errors: 最初の chunk が seq 0 でない時と、同じ seq が続く時も tts-worker-failed", () => {
    expect([
      codeOf(feed(createSynthesis("1"), chunk("1", 1, 1, 2))),
      codeOf(feed(createSynthesis("1"), chunk("1", 0, 1, 2), chunk("1", 0, 3, 4))),
    ]).toEqual(["tts-worker-failed", "tts-worker-failed"]);
  });

  it("tm-proto-pcm-cap: PCM の合計が上限ちょうどなら受け、1 バイトでも超えたら tts-worker-failed", () => {
    const atCap = feed(createSynthesis("1", 8), chunk("1", 0, 1, 2, 3, 4, 5, 6, 7, 8));
    const overCap = feed(atCap, chunk("1", 1, 9));

    expect([atCap.state, overCap]).toEqual(["pending", { state: "failed", code: "tts-worker-failed" }]);
    expect(codeOf(feed(atCap, end("1", 4)))).toBe("done");
    expect(codeOf(feed(createSynthesis("1", 8), chunk("1", 0, 1, 2, 3, 4, 5, 6, 7, 8, 9)))).toBe("tts-worker-failed");
  });
});
