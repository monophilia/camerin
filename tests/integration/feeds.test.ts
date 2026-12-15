import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, NEWS_FEED, WEATHER } from "../../src/contract/types";
import type { Json } from "../../src/contract/types";
import { createOpenMeteoProvider } from "../../src/main/adapters/open-meteo";
import { createRssFetcher } from "../../src/main/adapters/rss-fetch";

type Responder = (url: string, signal: AbortSignal | undefined) => Response | Promise<Response>;

type FetchCall = { readonly url: string; readonly init: RequestInit | undefined };

type StubFetch = { readonly fetch: typeof fetch; readonly calls: FetchCall[] };

const stubFetch = (respond: Responder): StubFetch => {
  const calls: FetchCall[] = [];
  const stub: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    return respond(url, init?.signal ?? undefined);
  };
  return { fetch: stub, calls };
};

const unreachable: Responder = () => Promise.reject(new TypeError("fetch failed"));

const hangUntilAborted: Responder = (_url, signal) =>
  new Promise((_resolve, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
  });

const jsonResponse = (body: Json, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const chunkedBody = (chunkBytes: number, chunkCount: number): { readonly body: ReadableStream<Uint8Array>; pulled(): number } => {
  const chunk = new Uint8Array(chunkBytes).fill(0x20);
  const progress = { pulled: 0 };
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (progress.pulled >= chunkCount) return controller.close();
      progress.pulled += 1;
      return controller.enqueue(chunk);
    },
  });
  return { body, pulled: () => progress.pulled };
};

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

const FORECAST = {
  current: { time: "2026-12-15T05:15", temperature_2m: 12.3, relative_humidity_2m: 74, weather_code: 1 },
  hourly: {
    time: HOURS.map((hour) => `2026-12-15T${String(hour).padStart(2, "0")}:00`),
    temperature_2m: HOURS.map((hour) => hour + 0.5),
    weather_code: HOURS.map((hour) => (hour === 12 ? 61 : 1)),
    precipitation_probability: HOURS.map((hour) => hour * 2),
  },
} satisfies Json;

const DEFAULT_LIMITS = { timeoutMs: WEATHER.timeoutMs, maxBytes: WEATHER.maxBytes };

const weatherProvider = (fetchFn: typeof fetch, limits: { readonly timeoutMs: number; readonly maxBytes: number } = DEFAULT_LIMITS) =>
  createOpenMeteoProvider({ settings: () => DEFAULT_SETTINGS.weather, fetch: fetchFn, ...limits });

describe("createOpenMeteoProvider", () => {
  it("ts-open-meteo-map: 天気の応答を、地点名・日本語の天気・気温・湿度・時間ごとの 5 件に写す", async () => {
    const provider = weatherProvider(stubFetch(() => jsonResponse(FORECAST)).fetch);

    expect(await provider.fetch()).toEqual({
      ok: true,
      value: {
        city: "東京",
        condition: "晴れ",
        tempC: 12.3,
        humidityPct: 74,
        hourly: [
          { hour: 9, condition: "晴れ", tempC: 9.5, precipPct: 18 },
          { hour: 12, condition: "雨", tempC: 12.5, precipPct: 24 },
          { hour: 15, condition: "晴れ", tempC: 15.5, precipPct: 30 },
          { hour: 18, condition: "晴れ", tempC: 18.5, precipPct: 36 },
          { hour: 21, condition: "晴れ", tempC: 21.5, precipPct: 42 },
        ],
        fetchedAt: expect.any(String),
      },
    });
  });

  it("ts-open-meteo-unknown-code: 表に無い天気コードは「不明」", async () => {
    const unknownCode = { ...FORECAST, current: { ...FORECAST.current, weather_code: 4 } };
    const provider = weatherProvider(stubFetch(() => jsonResponse(unknownCode)).fetch);

    const view = await provider.fetch();

    expect(view.ok && view.value.condition).toBe("不明");
  });

  it.each([
    { name: "JSON として読めない本文", respond: () => new Response("<html>bad gateway</html>", { status: 502 }) },
    { name: "current が無い JSON", respond: () => jsonResponse({ hourly: FORECAST.hourly }) },
    { name: "Open-Meteo のエラー応答", respond: () => jsonResponse({ error: true, reason: "Latitude must be in range of -90 to 90" }, 400) },
  ])("ts-open-meteo-bad: $name は feed-bad-response", async ({ respond }) => {
    const provider = weatherProvider(stubFetch(respond).fetch);

    expect(await provider.fetch()).toEqual({ ok: false, code: "feed-bad-response" });
  });

  it("ts-open-meteo-timeout: 応答が timeoutMs を過ぎると feed-timeout", async () => {
    const slowProvider = weatherProvider(stubFetch(hangUntilAborted).fetch, { timeoutMs: 50, maxBytes: WEATHER.maxBytes });

    expect(await slowProvider.fetch()).toEqual({ ok: false, code: "feed-timeout" });
  });

  it("ts-open-meteo-query: 要求の URL には緯度・経度と WEATHER.query だけが載る", async () => {
    const stub = stubFetch(() => jsonResponse(FORECAST));

    await weatherProvider(stub.fetch).fetch();

    expect(stub.calls.map(({ url }) => url)).toEqual([`${WEATHER.endpoint}?latitude=35.68&longitude=139.76&${WEATHER.query}`]);
    expect(stub.calls.map(({ init }) => init)).toEqual([{ redirect: "error", signal: expect.any(AbortSignal) }]);
  });

  it("ts-open-meteo-network: つながらない時は feed-network、応答が maxBytes を超える時は feed-too-large で、超えた分は読まない", async () => {
    const offline = weatherProvider(stubFetch(unreachable).fetch);
    const stream = chunkedBody(16, 100);
    const huge = weatherProvider(stubFetch(() => new Response(stream.body)).fetch, { timeoutMs: WEATHER.timeoutMs, maxBytes: 64 });

    expect([await offline.fetch(), await huge.fetch()]).toEqual([
      { ok: false, code: "feed-network" },
      { ok: false, code: "feed-too-large" },
    ]);
    expect(stream.pulled()).toBeLessThan(100);
  });

  it("ts-open-meteo-network: 応答が maxBytes ちょうどなら取れ、1 バイト超えると feed-too-large", async () => {
    const body = JSON.stringify(FORECAST);
    const size = new TextEncoder().encode(body).length;
    const respond: Responder = () => new Response(body);

    const atLimit = await weatherProvider(stubFetch(respond).fetch, { timeoutMs: WEATHER.timeoutMs, maxBytes: size }).fetch();
    const overLimit = await weatherProvider(stubFetch(respond).fetch, { timeoutMs: WEATHER.timeoutMs, maxBytes: size - 1 }).fetch();

    expect([atLimit.ok, overLimit]).toEqual([true, { ok: false, code: "feed-too-large" }]);
  });
});

const OK_URL = "https://example.com/ok.xml";
const DOWN_URL = "https://example.com/down.xml";
const MISSING_URL = "https://example.com/missing.xml";
const HUGE_URL = "https://example.com/huge.xml";

const respondByUrl: Responder = (url) => {
  switch (url) {
    case OK_URL:
      return new Response("<rss/>");
    case MISSING_URL:
      return new Response("not found", { status: 404 });
    case HUGE_URL:
      return new Response("x".repeat(NEWS_FEED.maxBytes + 1));
    default:
      return Promise.reject(new TypeError("fetch failed"));
  }
};

const rssFetcher = (feedUrls: readonly string[], fetchFn: typeof fetch) => createRssFetcher({ settings: () => ({ feedUrls }), fetch: fetchFn });

describe("createRssFetcher", () => {
  it("ts-rss-not-configured: URL が 0 件なら feed-not-configured で、何も要求しない", async () => {
    const stub = stubFetch(respondByUrl);
    const fetcher = rssFetcher([], stub.fetch);

    expect([await fetcher.fetch(), stub.calls]).toEqual([{ ok: false, code: "feed-not-configured" }, []]);
  });

  it("ts-rss-https-only: https の URL だけを取りに行き、http の URL は要求しない", async () => {
    const stub = stubFetch(() => new Response("<rss/>"));
    const fetcher = rssFetcher(["http://example.com/old.xml", "https://example.com/feed.xml"], stub.fetch);

    const result = await fetcher.fetch();

    const requested = stub.calls.map(({ url }) => url);
    expect(requested).toEqual(["https://example.com/feed.xml"]);
    expect(result).toEqual({ ok: true, value: [{ url: "https://example.com/feed.xml", xml: "<rss/>" }] });
    expect(stub.calls.map(({ init }) => init)).toEqual([{ redirect: "error", signal: expect.any(AbortSignal) }]);
  });

  it("ts-rss-network: 設定した RSS のすべてが失敗すると feed-network。1 つでも取れれば、取れたものだけを返す", async () => {
    const allFail = rssFetcher([DOWN_URL, MISSING_URL, HUGE_URL], stubFetch(respondByUrl).fetch);
    const oneOk = rssFetcher([DOWN_URL, OK_URL, MISSING_URL, HUGE_URL], stubFetch(respondByUrl).fetch);

    expect([await allFail.fetch(), await oneOk.fetch()]).toEqual([
      { ok: false, code: "feed-network" },
      { ok: true, value: [{ url: OK_URL, xml: "<rss/>" }] },
    ]);
  });
});
