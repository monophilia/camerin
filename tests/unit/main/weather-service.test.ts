import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, WEATHER } from "../../../src/contract/types";
import type { FeedFailure, Result, Settings, WeatherView } from "../../../src/contract/types";
import { createWeatherService } from "../../../src/main/services/weather";

type Place = Settings["weather"];
type Reply = Result<WeatherView, FeedFailure>;

const AT = "2026-12-15T09:00:00+09:00";
const TOKYO: Place = DEFAULT_SETTINGS.weather;
const OSAKA: Place = { latitude: 34.69, longitude: 135.5, cityLabel: "大阪" };

const viewOf = (city: string): WeatherView => ({
  city,
  condition: "晴れ",
  icon: "mostly-clear",
  tempC: 18,
  humidityPct: 40,
  hourly: [],
  fetchedAt: AT,
});

const succeed = (city: string): Reply => ({ ok: true, value: viewOf(city) });
const FAILURE: Reply = { ok: false, code: "feed-network" };

const codeOf = (reply: Reply): string => (reply.ok ? "ok" : reply.code);

const deferred = <T>() => {
  const slot: { resolve: (value: T) => void } = { resolve: () => undefined };
  const promise = new Promise<T>((resolve) => {
    slot.resolve = resolve;
  });
  return { promise, resolve: (value: T) => slot.resolve(value) };
};

const respondWithSuccess = async (place: Place): Promise<Reply> => succeed(place.cityLabel);

const setup = (respond: (place: Place) => Promise<Reply> = respondWithSuccess) => {
  const world = { now: 1_000_000, respond };
  const calls: Place[] = [];
  const spoken: (WeatherView | null)[] = [];
  const service = createWeatherService(
    {
      fetch: (place) => {
        calls.push(place);
        return world.respond(place);
      },
      now: () => world.now,
      onSpeechWeather: (view) => {
        spoken.push(view);
      },
    },
    TOKYO,
  );
  return { service, world, calls, spoken };
};

describe("weather-service", () => {
  it("tm-weather-expiry: キャッシュの期限ちょうどまでは保持を返し、過ぎたら取り直す", async () => {
    const { service, world, calls } = setup();

    await service.get(false);
    world.now += WEATHER.cacheMs;
    await service.get(false);
    const callsAtLimit = calls.length;
    world.now += 1;
    await service.get(false);
    const callsAfterLimit = calls.length;

    expect([callsAtLimit, callsAfterLimit]).toEqual([1, 2]);
  });

  it("tm-weather-coalesce: 取得中に来た 2 つ目の要求は、同じ取得の結果を待つ", async () => {
    const gate = deferred<Reply>();
    const { service, calls } = setup(() => gate.promise);

    const pendingFirst = service.get(false);
    const pendingSecond = service.get(false);
    gate.resolve(succeed("東京"));
    const first = await pendingFirst;
    const second = await pendingSecond;
    const fetchCalls = calls.length;

    expect([fetchCalls, first, second]).toEqual([1, succeed("東京"), succeed("東京")]);
  });

  it("tm-weather-refresh: refresh が true の要求は、最小間隔を過ぎていれば保持を使わずに取り直す", async () => {
    const { service, world, calls } = setup();

    await service.get(false);
    world.now += WEATHER.refreshMinIntervalMs + 1;
    await service.get(true);
    const fetchCalls = calls.length;

    expect(fetchCalls).toBe(2);
  });

  it("tm-weather-refresh-flood: 最小間隔の中の refresh は、外部へ取りに行かず保持した値を返す", async () => {
    const { service, world, calls } = setup();

    const first = await service.get(false);
    const repeated = await service.get(true);
    world.now += WEATHER.refreshMinIntervalMs;
    const atLimit = await service.get(true);
    const fetchCalls = calls.length;

    expect(fetchCalls).toBe(1);
    expect([repeated, atLimit]).toEqual([first, first]);
  });

  it("tm-weather-failure: 取得の失敗は、前の保持も捨て、セリフ用の天気を null にして失敗コードを返し、最小間隔を過ぎた次の要求で取り直す", async () => {
    const { service, world, calls, spoken } = setup();

    await service.get(false);
    world.respond = async () => FAILURE;
    world.now += WEATHER.refreshMinIntervalMs + 1;
    const reply = await service.get(true);
    const speechWeather = spoken.at(-1);
    const sameMoment = await service.get(false);
    world.respond = respondWithSuccess;
    world.now += WEATHER.refreshMinIntervalMs + 1;
    const retried = await service.get(false);
    const fetchCallsAfterRetry = calls.length;

    expect({ code: codeOf(reply), speech: speechWeather, calls: fetchCallsAfterRetry }).toEqual({
      code: "feed-network",
      speech: null,
      calls: 3,
    });
    expect([codeOf(sameMoment), codeOf(retried)]).toEqual(["feed-network", "ok"]);
  });

  it("tm-weather-failure-flood: 失敗の直後（最小間隔の中）の要求は、refresh によらず外部へ取りに行かず、同じ失敗を返す", async () => {
    const { service, world, calls } = setup(async () => FAILURE);

    const first = await service.get(false);
    const refreshed = await service.get(true);
    world.now += WEATHER.refreshMinIntervalMs;
    const atLimit = await service.get(false);

    expect({ calls: calls.length, codes: [first, refreshed, atLimit].map(codeOf) }).toEqual({
      calls: 1,
      codes: ["feed-network", "feed-network", "feed-network"],
    });
  });

  it("tm-weather-invalidate: 地点が変わると、保持した値とセリフ用の天気を直ちに捨て、次の要求は新しい地点で取り直す", async () => {
    const { service, calls, spoken } = setup();

    await service.get(false);
    service.setPlace(OSAKA);
    const speechAfterChange = spoken.at(-1);
    await service.get(false);
    const placeOfSecondFetch = calls[1];

    expect({ speechAfterChange, placeOfSecondFetch }).toEqual({ speechAfterChange: null, placeOfSecondFetch: OSAKA });
  });

  it.each([
    { field: "latitude", place: { ...TOKYO, latitude: OSAKA.latitude } },
    { field: "longitude", place: { ...TOKYO, longitude: OSAKA.longitude } },
    { field: "cityLabel", place: { ...TOKYO, cityLabel: OSAKA.cityLabel } },
  ])("tm-weather-invalidate: $field だけが違う地点でも、保持を捨てて取り直す", async ({ place }) => {
    const { service, calls } = setup();

    await service.get(false);
    service.setPlace(place);
    await service.get(false);

    expect(calls).toEqual([TOKYO, place]);
  });

  it("tm-weather-invalidate: 地点が変わると、直前の失敗の記憶も捨て、最小間隔の中でも新しい地点で取り直す", async () => {
    const { service, calls } = setup(async () => FAILURE);

    await service.get(false);
    service.setPlace(OSAKA);
    await service.get(false);

    expect(calls).toEqual([TOKYO, OSAKA]);
  });

  it("tm-weather-same-place: 同じ地点の setPlace は、保持を捨てない", async () => {
    const { service, calls, spoken } = setup();

    await service.get(false);
    service.setPlace({ ...TOKYO });
    await service.get(false);
    const fetchCalls = calls.length;

    expect(fetchCalls).toBe(1);
    expect(spoken).toEqual([viewOf("東京")]);
  });

  it("tm-weather-stale-drop: 取得中に地点が変わったら、古い地点の結果を保持もセリフにも入れず、新しい地点の結果を返す", async () => {
    const tokyoGate = deferred<Reply>();
    const { service, calls, spoken } = setup((place) =>
      place.cityLabel === "東京" ? tokyoGate.promise : Promise.resolve(succeed(place.cityLabel)),
    );

    const pending = service.get(false);
    service.setPlace(OSAKA);
    tokyoGate.resolve(succeed("東京"));
    const reply = await pending;
    const speechWeather = spoken.at(-1);
    const held = await service.get(false);

    expect({
      returnedCity: reply.ok ? reply.value.city : reply.code,
      speechCity: speechWeather?.city,
    }).toEqual({ returnedCity: "大阪", speechCity: "大阪" });
    expect({
      spokenCities: spoken.map((view) => view?.city ?? null),
      fetchedCities: calls.map((place) => place.cityLabel),
      held,
    }).toEqual({ spokenCities: [null, "大阪"], fetchedCities: ["東京", "大阪"], held: succeed("大阪") });
  });
});
