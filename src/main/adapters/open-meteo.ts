import { WEATHER, WMO_CONDITIONS, WMO_UNKNOWN_ICON, WMO_UNKNOWN_LABEL } from "../../contract/types";
import type { FeedFailure, FeedProvider, Json, Result, Settings, WeatherHour, WeatherView } from "../../contract/types";
import { isFiniteNumber, isText, listOf, shape } from "../../shared/guards/primitives";
import { readBoundedText } from "./bounded-body";

type Current = {
  readonly time: string;
  readonly temperature_2m: number;
  readonly relative_humidity_2m: number;
  readonly weather_code: number;
};

type Hourly = {
  readonly time: readonly string[];
  readonly temperature_2m: readonly number[];
  readonly weather_code: readonly number[];
  readonly precipitation_probability: readonly number[];
};

type Forecast = { readonly current: Current; readonly hourly: Hourly };

const isForecast = shape<Forecast>({
  current: shape<Current>({
    time: isText,
    temperature_2m: isFiniteNumber,
    relative_humidity_2m: isFiniteNumber,
    weather_code: isFiniteNumber,
  }),
  hourly: shape<Hourly>({
    time: listOf(isText),
    temperature_2m: listOf(isFiniteNumber),
    weather_code: listOf(isFiniteNumber),
    precipitation_probability: listOf(isFiniteNumber),
  }),
});

const parseJson = (text: string): Json | null => {
  try {
    const parsed: Json = JSON.parse(text);
    return parsed;
  } catch {
    return null;
  }
};

const conditionOf = (code: number): Pick<WeatherView, "condition" | "icon"> => {
  const entry = WMO_CONDITIONS.find(({ codes }) => codes.includes(code));
  return entry === undefined
    ? { condition: WMO_UNKNOWN_LABEL, icon: WMO_UNKNOWN_ICON }
    : { condition: entry.label, icon: entry.icon };
};

const hourOf = (time: string): number => Number(time.slice(11, 13));

const hourlyOf = (hourly: Hourly): readonly WeatherHour[] =>
  WEATHER.hourlyHours.flatMap((hour) => {
    const index = hourly.time.findIndex((time) => hourOf(time) === hour);
    const tempC = hourly.temperature_2m[index];
    const code = hourly.weather_code[index];
    const precipPct = hourly.precipitation_probability[index];
    return tempC === undefined || code === undefined || precipPct === undefined
      ? []
      : [{ hour, ...conditionOf(code), tempC, precipPct }];
  });

const toWeatherView = ({ current, hourly }: Forecast, city: string): WeatherView => ({
  city,
  ...conditionOf(current.weather_code),
  tempC: current.temperature_2m,
  humidityPct: current.relative_humidity_2m,
  hourly: hourlyOf(hourly),
  fetchedAt: new Date().toISOString(),
});

export const createOpenMeteoProvider = (deps: {
  settings(): Settings["weather"];
  fetch: typeof fetch;
  timeoutMs: number;
  maxBytes: number;
}): FeedProvider<WeatherView> => {
  const load = async (): Promise<Result<WeatherView, FeedFailure>> => {
    const { latitude, longitude, cityLabel } = deps.settings();
    const signal = AbortSignal.timeout(deps.timeoutMs);
    try {
      const response = await deps.fetch(`${WEATHER.endpoint}?latitude=${latitude}&longitude=${longitude}&${WEATHER.query}`, {
        signal,
        redirect: "error",
      });
      const body = await readBoundedText(response, deps.maxBytes);
      if (!body.ok) return body;
      const forecast = parseJson(body.value);
      return isForecast(forecast) ? { ok: true, value: toWeatherView(forecast, cityLabel) } : { ok: false, code: "feed-bad-response" };
    } catch {
      return { ok: false, code: signal.aborted ? "feed-timeout" : "feed-network" };
    }
  };
  return { fetch: load };
};
