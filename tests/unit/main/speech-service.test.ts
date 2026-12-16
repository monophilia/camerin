import { setImmediate as macrotask } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, EMPTY_STORE, FIXED_LINES, MCP } from "../../../src/contract/types";
import type {
  FeedFailure,
  FeedProvider,
  OrcaItem,
  OrcaLinkState,
  PresenceMode,
  Result,
  ScheduleItem,
  SpeechPayload,
  SpeechTrigger,
  StoreData,
  WeatherView,
} from "../../../src/contract/types";
import { cachedFeed } from "../../../src/main/services/feed-cache";
import { createSpeechService } from "../../../src/main/services/speech";
import type { SpeechPorts } from "../../../src/main/services/speech";
import { resolveLine } from "../../../src/main/services/speech-lines";
import type { VoiceResult, VoiceService } from "../../../src/main/services/voice";

const AT = "2026-12-15T09:00:00+09:00";
const START = new Date(2026, 11, 15, 9, 0, 0).getTime();
const AUDIO: VoiceResult = { wav: new Uint8Array([1, 2, 3]), timeline: null, voiceStatus: "audio" };

const scheduleItem = (id: string, done: boolean): ScheduleItem => ({
  id,
  date: "2026-12-15",
  time: "09:00",
  title: "歯医者",
  category: "私用",
  done,
});

const needsYouItem: OrcaItem = {
  number: 1,
  title: "実装",
  description: "説明",
  doneMeans: "テストが通る",
  status: "needs-you",
  chatId: null,
  updatedAt: AT,
};

const STORE: StoreData = {
  ...EMPTY_STORE,
  schedule: [scheduleItem("s1", false), scheduleItem("s2", false), scheduleItem("s3", true)],
  orca: { ...EMPTY_STORE.orca, items: [needsYouItem] },
};

const TOKYO: WeatherView = {
  city: "東京",
  condition: "晴れ",
  icon: "mostly-clear",
  tempC: 12,
  humidityPct: 40,
  hourly: [],
  fetchedAt: AT,
};

const QUESTION_ASKED: SpeechTrigger = { kind: "question-asked", questionId: "q1" };
const CHAT_REPLIED: SpeechTrigger = { kind: "chat-replied", chatId: "c1" };

type World = { mode: PresenceMode; link: OrcaLinkState; now: number };

const IMMEDIATE_VOICE: VoiceService = { obtain: async () => AUDIO, settingsChanged: async () => undefined };

const setup = (initial: Partial<World> = {}, lines: SpeechPorts["resolveLine"] = resolveLine, voice: VoiceService = IMMEDIATE_VOICE) => {
  const world: World = { mode: "hidden", link: "connected", now: START, ...initial };
  const pushed: SpeechPayload[] = [];
  const ids = { count: 0 };
  const service = createSpeechService({
    resolveLine: lines,
    store: () => STORE,
    voice,
    settings: () => DEFAULT_SETTINGS,
    push: (payload) => {
      pushed.push(payload);
    },
    mode: () => world.mode,
    link: () => world.link,
    clock: { now: () => world.now },
    newId: () => {
      ids.count += 1;
      return `u${ids.count}`;
    },
  });
  return { service, world, pushed };
};

const texts = (payloads: readonly SpeechPayload[]): string[] => payloads.map((payload) => payload.text);

describe("speech-service", () => {
  it("ts-speech-inject-manual: 手動表示中の注入は直ちに再生され、played を返す", async () => {
    const { service, pushed } = setup({ mode: "manual" });

    const outcome = service.inject("こんにちは", "happy");
    await macrotask();

    expect([outcome, pushed.map((p) => p.text)]).toEqual([{ ok: true, value: "played" }, ["こんにちは"]]);
    expect(pushed[0]).toEqual({
      utteranceId: "u1",
      text: "こんにちは",
      expression: "happy",
      origin: "injected",
      ...AUDIO,
    });
  });

  it("ts-speech-inject-queue: 非表示の間の注入は待たされ、手動表示で古い順に再生される", async () => {
    const { service, world, pushed } = setup({ mode: "hidden" });

    const outcomes = [service.inject("一", "neutral"), service.inject("二", "neutral")];
    await macrotask();
    const pushedBefore = [...pushed];
    world.mode = "manual";
    service.flush();
    await macrotask();
    const pushedAfter = [...pushed];

    expect(outcomes).toEqual([
      { ok: true, value: "queued" },
      { ok: true, value: "queued" },
    ]);
    expect([pushedBefore.length, pushedAfter.map((p) => p.text)]).toEqual([0, ["一", "二"]]);
    expect(service.queued()).toBe(0);
  });

  it("ts-speech-queue-full: 待ち行列が injectedQueueMax 件の時の注入は mcp-queue-full で、待ち行列は変わらない", async () => {
    const { service, world, pushed } = setup({ mode: "hidden" });
    const fills = Array.from({ length: MCP.injectedQueueMax }, (_, i) => service.inject(`詰め${i}`, "neutral"));

    const ninth = service.inject("あふれ", "neutral");
    const queuedAfter = service.queued();
    world.mode = "manual";
    service.flush();
    await macrotask();

    expect(fills.every((outcome) => outcome.ok)).toBe(true);
    expect([ninth, queuedAfter]).toEqual([{ ok: false, code: "mcp-queue-full" }, MCP.injectedQueueMax]);
    expect(texts(pushed)).toEqual(Array.from({ length: MCP.injectedQueueMax }, (_, i) => `詰め${i}`));
  });

  it.each([
    { name: "ちょうど injectedTtlMs の経過", elapsed: MCP.injectedTtlMs, expected: ["古い", "新しい"] },
    { name: "injectedTtlMs を 1ms 過ぎた", elapsed: MCP.injectedTtlMs + 1, expected: ["新しい"] },
  ])("ts-speech-ttl: $name 注入の再生", async ({ elapsed, expected }) => {
    const { service, world, pushed } = setup({ mode: "hidden" });

    service.inject("古い", "neutral");
    world.now += elapsed;
    service.inject("新しい", "neutral");
    world.mode = "manual";
    service.flush();
    await macrotask();

    expect(pushed.map((p) => p.text)).toEqual(expected);
    expect(service.queued()).toBe(0);
  });

  it("ts-speech-announce-dedupe: 同じ定型セリフの知らせは、待ち行列に 1 件だけ持つ", () => {
    const { service } = setup({ mode: "hidden" });

    const outcomes = [service.announce(CHAT_REPLIED), service.announce(CHAT_REPLIED)];

    expect(outcomes).toEqual(["queued", "queued"]);
    expect(service.queued()).toBe(1);
  });

  it("ts-speech-announce-dedupe: 手動表示で、同じ定型セリフの音声を用意している間に届いた知らせは送らない", async () => {
    const release: { current: () => void } = { current: () => undefined };
    const gate = new Promise<void>((resolve) => {
      release.current = resolve;
    });
    const slowVoice: VoiceService = {
      obtain: async () => {
        await gate;
        return AUDIO;
      },
      settingsChanged: async () => undefined,
    };
    const { service, pushed } = setup({ mode: "manual" }, resolveLine, slowVoice);

    const outcomes = [service.announce(CHAT_REPLIED), service.announce(CHAT_REPLIED), service.announce(QUESTION_ASKED)];
    release.current();
    await macrotask();
    const afterDelivery = service.announce(CHAT_REPLIED);
    await macrotask();

    expect(outcomes).toEqual(["played", "played", "played"]);
    expect(afterDelivery).toBe("played");
    expect(texts(pushed)).toEqual([FIXED_LINES["chat-replied"].text, FIXED_LINES["question-asked"].text, FIXED_LINES["chat-replied"].text]);
  });

  it("ts-speech-announce-dedupe: 待たせた定型セリフと同じ知らせが手動表示で届いた時は、待たせた 1 件だけを送る", async () => {
    const { service, world, pushed } = setup({ mode: "hidden" });

    service.announce(CHAT_REPLIED);
    world.mode = "manual";
    const outcome = service.announce(CHAT_REPLIED);
    await macrotask();

    expect(outcome).toBe("played");
    expect(texts(pushed)).toEqual([FIXED_LINES["chat-replied"].text]);
  });

  it("ts-speech-queue-full: 知らせが injectedQueueMax 件を超える時は、最も古い 1 件を捨てて件数を保つ", async () => {
    const numbered = { count: 0 };
    const distinct: SpeechPorts["resolveLine"] = () => {
      numbered.count += 1;
      return { text: `知らせ${numbered.count}`, expression: "neutral", origin: "template", fixedLineId: null };
    };
    const { service, world, pushed } = setup({ mode: "hidden" }, distinct);

    const outcomes = Array.from({ length: MCP.injectedQueueMax + 1 }, () => service.announce(CHAT_REPLIED));
    const queuedAfter = service.queued();
    world.mode = "manual";
    service.flush();
    await macrotask();

    expect(new Set(outcomes)).toEqual(new Set(["queued"]));
    expect(queuedAfter).toBe(MCP.injectedQueueMax);
    expect(texts(pushed)).toEqual(Array.from({ length: MCP.injectedQueueMax }, (_, i) => `知らせ${i + 2}`));
  });

  it("ts-feed-cache: 成功の結果は ttlMs の間だけ保持し、失敗は保持しない", async () => {
    const ttlMs = 1000;
    const time = { now: 5000 };
    const failure: Result<string, FeedFailure> = { ok: false, code: "feed-network" };
    const scripted = (results: readonly Result<string, FeedFailure>[]) => {
      const state = { calls: 0 };
      const provider: FeedProvider<string> = {
        fetch: async () => {
          const result = results[state.calls] ?? failure;
          state.calls += 1;
          return result;
        },
      };
      return { provider, calls: () => state.calls };
    };
    const steady = scripted([
      { ok: true, value: "a" },
      { ok: true, value: "b" },
    ]);
    const cached = cachedFeed(steady.provider, ttlMs, () => time.now);

    const first = await cached.fetch();
    time.now += ttlMs;
    const within = await cached.fetch();
    const callsWithinTtl = steady.calls();
    time.now += 1;
    const after = await cached.fetch();
    const callsAfterTtl = steady.calls();

    const flaky = scripted([failure, { ok: true, value: "c" }]);
    const retrying = cachedFeed(flaky.provider, ttlMs, () => time.now);
    const failed = await retrying.fetch();
    const recovered = await retrying.fetch();
    const callsAfterFailure = flaky.calls();

    expect([callsWithinTtl, callsAfterTtl, callsAfterFailure]).toEqual([1, 2, 2]);
    expect([first, within, after]).toEqual([
      { ok: true, value: "a" },
      { ok: true, value: "a" },
      { ok: true, value: "b" },
    ]);
    expect([failed, recovered]).toEqual([failure, { ok: true, value: "c" }]);
  });

  it("ts-speech-weather-failed: 天気の取得の失敗を受けた後は、weather-open のセリフが取得できない旨に戻る", async () => {
    const { service } = setup();

    service.setWeather(TOKYO);
    service.setWeather(null);
    const afterFailure = await service.request({ kind: "weather-open" });

    expect(afterFailure.text).toBe(FIXED_LINES["weather-unavailable"].text);
  });

  it("ts-speech-announce-order: 手動表示で知らせる時に待ち行列が残っていれば、先に古いものを送ってから新しいものを送る", async () => {
    const { service, world, pushed } = setup({ mode: "hidden" });

    service.inject("古い知らせ", "neutral");
    world.mode = "manual";
    const outcome = service.inject("新しい知らせ", "neutral");
    await macrotask();

    expect(outcome).toEqual({ ok: true, value: "played" });
    expect(pushed.map((p) => p.text)).toEqual(["古い知らせ", "新しい知らせ"]);
    expect(service.queued()).toBe(0);
  });

  it("ts-speech-announce-order: announce も、待ち行列の古いものの後に送り、played を返す", async () => {
    const { service, world, pushed } = setup({ mode: "hidden" });

    service.inject("古い知らせ", "neutral");
    world.mode = "manual";
    const outcome = service.announce(QUESTION_ASKED);
    await macrotask();

    expect(outcome).toBe("played");
    expect(pushed.map((p) => p.text)).toEqual(["古い知らせ", FIXED_LINES["question-asked"].text]);
  });

  it("ts-speech-tap-advance: タップのセリフは要求のたびに順番が進み、2 回目は件数の報告になる", async () => {
    const { service } = setup({ link: "connected" });

    const first = await service.request({ kind: "tap" });
    const second = await service.request({ kind: "tap" });

    expect([first.text, second.text]).toEqual([
      FIXED_LINES["tap-1"].text,
      "未完了の予定は2件、確認待ちは1件です。",
    ]);
    expect(first).toEqual({
      utteranceId: "u1",
      text: FIXED_LINES["tap-1"].text,
      expression: FIXED_LINES["tap-1"].expression,
      origin: "fixed",
      ...AUDIO,
    });
  });

  it("tm-speech-weather-open: 天気のサービスが知らせた値が、weather-open のセリフに使われる", async () => {
    const { service } = setup();

    const before = await service.request({ kind: "weather-open" });
    service.setWeather(TOKYO);
    const payload = await service.request({ kind: "weather-open" });

    expect(payload.text).toContain("東京");
    expect([before.text, payload.text]).toEqual([
      FIXED_LINES["weather-unavailable"].text,
      "東京は晴れ、気温は12度です。",
    ]);
  });

  it("ts-speech-flush-link: 手動表示でも未接続の間は待たせた知らせを送らず、接続中になってからの flush で送る", async () => {
    const { service, world, pushed } = setup({ mode: "hidden", link: "connected" });

    service.inject("知らせ", "neutral");
    world.mode = "manual";
    world.link = "disconnected";
    service.flush();
    await macrotask();
    const pushedWhileDisconnected = [...pushed];
    world.link = "connected";
    service.flush();
    await macrotask();
    const pushedAfterConnected = [...pushed];

    expect([pushedWhileDisconnected.length, pushedAfterConnected.length]).toEqual([0, 1]);
    expect(service.queued()).toBe(0);
  });

  it("ts-speech-flush-link: 手動表示でも未接続の間は、注入と知らせを直ちに再生せず待たせる", async () => {
    const { service, pushed } = setup({ mode: "manual", link: "disconnected" });

    const injected = service.inject("注入", "neutral");
    const announced = service.announce(QUESTION_ASKED);
    await macrotask();

    expect([injected, announced, pushed.length, service.queued()]).toEqual([
      { ok: true, value: "queued" },
      "queued",
      0,
      2,
    ]);
  });
});
