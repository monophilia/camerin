import { describe, expect, it } from "vitest";
import type { SpeechPayload } from "../../../src/contract/types";
import { createAudioCache } from "../../../src/main/services/audio-cache";

const payload = (utteranceId: string, wav: Uint8Array | null): SpeechPayload => ({
  utteranceId,
  text: "こんにちは",
  expression: "neutral",
  origin: "fixed",
  wav,
  timeline: null,
  voiceStatus: wav === null ? "muted" : "audio",
});

const setup = (max = 2, ttlMs = 100) => {
  const clock = { current: 0 };
  const cache = createAudioCache({ max, ttlMs, now: () => clock.current });
  return { clock, cache };
};

describe("audio cache", () => {
  it("tu-audio-cache: 件数が max を超えたら最も古いものを捨てる", () => {
    const { cache } = setup();
    cache.toMeta(payload("u1", new Uint8Array([1])));
    cache.toMeta(payload("u2", new Uint8Array([2])));
    cache.toMeta(payload("u3", new Uint8Array([3])));

    expect(cache.get("u1")).toBe(null);
    expect(cache.get("u2")).toEqual(new Uint8Array([2]));
    expect(cache.get("u3")).toEqual(new Uint8Array([3]));
  });

  it("tu-audio-cache: 入れてから ttlMs までは取れ、超えたら null", () => {
    const { clock, cache } = setup();
    cache.toMeta(payload("u1", new Uint8Array([1])));

    clock.current = 100;
    expect(cache.get("u1")).toEqual(new Uint8Array([1]));

    clock.current = 101;
    expect(cache.get("u1")).toBe(null);
  });

  it("tu-audio-cache: toMeta の時にも期限切れを捨てて、件数の枠を空ける", () => {
    const { clock, cache } = setup(2, 100);
    cache.toMeta(payload("u1", new Uint8Array([1])));
    clock.current = 50;
    cache.toMeta(payload("u2", new Uint8Array([2])));
    clock.current = 120;
    cache.toMeta(payload("u3", new Uint8Array([3])));

    expect(cache.get("u2")).toEqual(new Uint8Array([2]));
    expect(cache.get("u3")).toEqual(new Uint8Array([3]));
  });

  it("tu-audio-cache: wav が null の payload は保持に入らず audioPath が null", () => {
    const { cache } = setup();
    const meta = cache.toMeta(payload("u1", null));

    expect(meta.audioPath).toBe(null);
    expect(cache.get("u1")).toBe(null);
    expect("wav" in meta).toBe(false);
  });

  it("tu-audio-cache: audioPath は /api/v1/speech/audio/ + encodeURIComponent(id)", () => {
    const { cache } = setup();
    const meta = cache.toMeta(payload("a/b c", new Uint8Array([1])));

    expect(meta.audioPath).toBe(`/api/v1/speech/audio/${encodeURIComponent("a/b c")}`);
    expect(meta.utteranceId).toBe("a/b c");
    expect(meta.text).toBe("こんにちは");
  });
});
