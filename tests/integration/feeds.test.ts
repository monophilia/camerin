import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, NEWS_FEED, WEATHER } from "../../src/contract/types";
import type { Json, WeatherView } from "../../src/contract/types";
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

const ICON_CODES: Readonly<Record<number, number>> = { 9: 0, 12: 3, 15: 61, 18: 65, 21: 3 };

const ICON_FORECAST = {
  current: { ...FORECAST.current, weather_code: 2 },
  hourly: { ...FORECAST.hourly, weather_code: HOURS.map((hour) => ICON_CODES[hour] ?? 1) },
} satisfies Json;

const DEFAULT_LIMITS = { timeoutMs: WEATHER.timeoutMs, maxBytes: WEATHER.maxBytes };

const weatherProvider = (fetchFn: typeof fetch, limits: { readonly timeoutMs: number; readonly maxBytes: number } = DEFAULT_LIMITS) =>
  createOpenMeteoProvider({ settings: () => DEFAULT_SETTINGS.weather, fetch: fetchFn, ...limits });

const weatherViewOf = async (provider: ReturnType<typeof weatherProvider>): Promise<WeatherView> => {
  const result = await provider.fetch();
  if (!result.ok) throw new Error(result.code);
  return result.value;
};

describe("createOpenMeteoProvider", () => {
  it("ts-open-meteo-map: 天気の応答を、地点名・日本語の天気・気温・湿度・時間ごとの 5 件に写す", async () => {
    const provider = weatherProvider(stubFetch(() => jsonResponse(FORECAST)).fetch);

    expect(await provider.fetch()).toEqual({
      ok: true,
      value: {
        city: "東京",
        condition: "晴れ",
        icon: "mostly-clear",
        tempC: 12.3,
        humidityPct: 74,
        hourly: [
          { hour: 9, condition: "晴れ", icon: "mostly-clear", tempC: 9.5, precipPct: 18 },
          { hour: 12, condition: "雨", icon: "rain", tempC: 12.5, precipPct: 24 },
          { hour: 15, condition: "晴れ", icon: "mostly-clear", tempC: 15.5, precipPct: 30 },
          { hour: 18, condition: "晴れ", icon: "mostly-clear", tempC: 18.5, precipPct: 36 },
          { hour: 21, condition: "晴れ", icon: "mostly-clear", tempC: 21.5, precipPct: 42 },
        ],
        fetchedAt: expect.any(String),
      },
    });
  });

  it("ti-open-meteo-icon: 天気の応答の写像は、現在と時間ごとの予報に、天気コードに対応するアイコンを入れる", async () => {
    const provider = weatherProvider(stubFetch(() => jsonResponse(ICON_FORECAST)).fetch);

    const view = await weatherViewOf(provider);

    expect([view.icon, view.hourly.map((hour) => hour.icon)]).toEqual(["partly-cloudy", ["clear", "cloudy", "rain", "rain", "cloudy"]]);
  });

  it("ti-open-meteo-unknown: 表に無い天気コードは、不明のラベルと不明のアイコンになる", async () => {
    const unknownCode = { ...FORECAST, current: { ...FORECAST.current, weather_code: 4 } };
    const provider = weatherProvider(stubFetch(() => jsonResponse(unknownCode)).fetch);

    const view = await weatherViewOf(provider);

    expect([view.condition, view.icon]).toEqual(["不明", "unknown"]);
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
const OLD_URL = "https://example.com/old.xml";
const MOVED_URL = "https://example.com/new.xml";

const redirectTo = (location: string): Response => new Response(null, { status: 301, headers: { location } });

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
    expect(stub.calls.map(({ init }) => init)).toEqual([{ redirect: "manual", signal: expect.any(AbortSignal) }]);
  });

  it("ts-rss-redirect: https への 301 を追い、リダイレクト先の本文を、設定した URL のフィードとして返す", async () => {
    const stub = stubFetch((url) => (url === OLD_URL ? redirectTo(MOVED_URL) : new Response("<rss/>")));
    const fetcher = rssFetcher([OLD_URL], stub.fetch);

    const result = await fetcher.fetch();

    expect(stub.calls.map(({ url }) => url)).toEqual([OLD_URL, MOVED_URL]);
    expect(result).toEqual({ ok: true, value: [{ url: OLD_URL, xml: "<rss/>" }] });
  });

  it("ts-rss-redirect: 相対の Location は、要求した URL を基準に解決して追う", async () => {
    const stub = stubFetch((url) => (url === OLD_URL ? redirectTo("/moved/feed.xml") : new Response("<rss/>")));
    const fetcher = rssFetcher([OLD_URL], stub.fetch);

    const result = await fetcher.fetch();

    expect(stub.calls.map(({ url }) => url)).toEqual([OLD_URL, "https://example.com/moved/feed.xml"]);
    expect(result.ok).toBe(true);
  });

  it.each([
    { name: "http の URL", location: "http://example.com/moved.xml" },
    { name: "https 以外の scheme", location: "ftp://example.com/moved.xml" },
  ])("ts-rss-redirect: Location が $name なら、そのフィードは失敗し、https 以外へは要求しない", async ({ location }) => {
    const stub = stubFetch((url) => (url === OLD_URL ? redirectTo(location) : new Response("<rss/>")));
    const fetcher = rssFetcher([OLD_URL], stub.fetch);

    const result = await fetcher.fetch();

    expect(result).toEqual({ ok: false, code: "feed-network" });
    expect(stub.calls.map(({ url }) => url)).toEqual([OLD_URL]);
  });

  it("ts-rss-redirect: Location の無いリダイレクトは、そのフィードの失敗", async () => {
    const stub = stubFetch(() => new Response(null, { status: 301 }));
    const fetcher = rssFetcher([OLD_URL], stub.fetch);

    expect(await fetcher.fetch()).toEqual({ ok: false, code: "feed-network" });
    expect(stub.calls).toHaveLength(1);
  });

  it("ts-rss-redirect: 3 回までは追い、4 回目のリダイレクトは追わずに、そのフィードの失敗", async () => {
    const hops = (count: number): Responder => (url) => {
      const index = Number(new URL(url).searchParams.get("hop") ?? 0);
      return index < count ? redirectTo(`${OLD_URL}?hop=${index + 1}`) : new Response("<rss/>");
    };
    const withinLimit = stubFetch(hops(3));
    const overLimit = stubFetch(hops(4));

    const reached = await rssFetcher([OLD_URL], withinLimit.fetch).fetch();
    const refused = await rssFetcher([OLD_URL], overLimit.fetch).fetch();

    expect([reached.ok, withinLimit.calls.length]).toEqual([true, 4]);
    expect([refused, overLimit.calls.length]).toEqual([{ ok: false, code: "feed-network" }, 4]);
  });

  it("ts-rss-redirect: タイムアウトはリダイレクトを含めた全体で 1 つの signal を共有する", async () => {
    const stub = stubFetch((url) => (url === OLD_URL ? redirectTo(MOVED_URL) : new Response("<rss/>")));

    await rssFetcher([OLD_URL], stub.fetch).fetch();

    const signals = stub.calls.map(({ init }) => init?.signal);
    expect(signals).toHaveLength(2);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
    expect(signals[1]).toBe(signals[0]);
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
