import { setImmediate as macrotask } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import type { SpeechPayload } from "../../../src/contract/types";
import { createSpeechSession } from "../../../src/renderer/app/speech-session";

const payload = (text: string, origin: SpeechPayload["origin"], utteranceId: string): SpeechPayload => ({
  utteranceId,
  text,
  expression: "neutral",
  origin,
  wav: null,
  timeline: null,
  voiceStatus: "muted",
});

const setup = () => {
  const played: string[] = [];
  const state = { speaking: false };
  const ids = { count: 0 };
  const session = createSpeechSession({
    player: {
      play: async (spoken) => {
        played.push(spoken.text);
        state.speaking = true;
      },
      tick: () => undefined,
      speaking: () => state.speaking,
      stop: () => {
        state.speaking = false;
      },
    },
    fetchSpeech: async () => null,
    canSpeak: () => true,
  });
  const push = (text: string, origin: SpeechPayload["origin"] = "fixed"): void => {
    ids.count += 1;
    session.push(payload(text, origin, `u${ids.count}`));
  };
  const finish = async (): Promise<void> => {
    await macrotask();
    state.speaking = false;
    session.tick(16);
    await macrotask();
  };
  return { session, played, push, finish };
};

describe("speech-session", () => {
  it("ts-session-fixed-dedupe: 再生中の定型セリフと同じ文の定型セリフは積まず、違う文は後に続ける", async () => {
    const rig = setup();
    rig.push("チャットに返事が届きました。");
    await macrotask();
    rig.push("チャットに返事が届きました。");
    rig.push("確認をお願いしたいことがあります。");
    await rig.finish();
    await rig.finish();
    await rig.finish();
    expect(rig.played).toEqual(["チャットに返事が届きました。", "確認をお願いしたいことがあります。"]);
  });

  it("ts-session-fixed-dedupe: 待ち行列にある定型セリフと同じ文の定型セリフは積まない", async () => {
    const rig = setup();
    rig.push("ニュースの話", "template");
    await macrotask();
    rig.push("確認をお願いしたいことがあります。");
    rig.push("確認をお願いしたいことがあります。");
    await rig.finish();
    await rig.finish();
    await rig.finish();
    expect(rig.played).toEqual(["ニュースの話", "確認をお願いしたいことがあります。"]);
  });

  it("ts-session-fixed-dedupe: 再生が終わった後に届いた同じ定型セリフは、もう一度再生する", async () => {
    const rig = setup();
    rig.push("チャットに返事が届きました。");
    await rig.finish();
    rig.push("チャットに返事が届きました。");
    await rig.finish();
    expect(rig.played).toEqual(["チャットに返事が届きました。", "チャットに返事が届きました。"]);
  });

  it("ts-session-play: play は再生中のセリフを止めて渡したセリフをすぐ再生し、待ち行列はその後に続ける", async () => {
    const rig = setup();
    rig.push("再生中の知らせ");
    await macrotask();
    rig.push("待っている知らせ", "template");
    rig.session.play(payload("音声のテストです。", "template", "test-1"));
    await macrotask();
    const interrupted = [...rig.played];
    await rig.finish();
    await rig.finish();
    expect([interrupted, rig.played]).toEqual([
      ["再生中の知らせ", "音声のテストです。"],
      ["再生中の知らせ", "音声のテストです。", "待っている知らせ"],
    ]);
  });

  it("ts-session-discard: discard は再生中のセリフを止め、待ち行列も捨てる", async () => {
    const rig = setup();
    rig.push("再生中の知らせ");
    await macrotask();
    rig.push("待っている知らせ", "template");
    rig.session.discard();
    await rig.finish();
    await rig.finish();
    expect([rig.played, rig.session.speaking()]).toEqual([["再生中の知らせ"], false]);
  });

  it("ts-session-fixed-dedupe: 定型でないセリフは、同じ文でも積む", async () => {
    const rig = setup();
    rig.push("同じ注入", "injected");
    await macrotask();
    rig.push("同じ注入", "injected");
    await rig.finish();
    await rig.finish();
    expect(rig.played).toEqual(["同じ注入", "同じ注入"]);
  });
});
