import { WEATHER, WEATHER_WIDGET } from "../../contract/types";
import type { FeedFailure, IpcFailure, Result, Settings, WeatherView, WeatherWidgetState } from "../../contract/types";

type Place = Settings["weather"];
type Reply = Result<WeatherView, FeedFailure | IpcFailure>;
type View = { readonly state: WeatherWidgetState; readonly weather: WeatherView | null; readonly refreshing: boolean };

type SessionDeps = {
  fetch(refresh: boolean): Promise<Reply>;
  now(): number;
  setTimer(callback: () => void, ms: number): number;
  clearTimer(handle: number): void;
  onChange(view: View): void;
};

export type WeatherSession = {
  setVisible(visible: boolean): void;
  setPlace(place: Place): void;
  refresh(): void;
  retry(): void;
  current(): { readonly state: WeatherWidgetState; readonly weather: WeatherView | null };
};

const samePlace = (a: Place, b: Place): boolean =>
  a.latitude === b.latitude && a.longitude === b.longitude && a.cityLabel === b.cityLabel;

const expiryAt = (value: WeatherView): number => Date.parse(value.fetchedAt) + WEATHER.cacheMs + WEATHER_WIDGET.expiryMarginMs;

export const createWeatherSession = (deps: SessionDeps): WeatherSession => {
  const visible = { current: false };
  const place: { current: Place | null } = { current: null };
  const weather: { current: WeatherView | null } = { current: null };
  const state: { current: WeatherWidgetState } = { current: "loading" };
  const timer: { current: number | null } = { current: null };
  const requestNo = { current: 0 };
  const inflight: { current: number | null } = { current: null };

  const emit = (): void => {
    deps.onChange({ state: state.current, weather: weather.current, refreshing: inflight.current === requestNo.current });
  };

  const cancelTimer = (): void => {
    if (timer.current === null) return;
    deps.clearTimer(timer.current);
    timer.current = null;
  };

  const schedule = (ms: number): void => {
    cancelTimer();
    timer.current = deps.setTimer(() => {
      timer.current = null;
      void load(false);
    }, ms);
  };

  const scheduleExpiry = (value: WeatherView): void => {
    const wait = expiryAt(value) - deps.now();
    schedule(wait > 0 ? wait : WEATHER_WIDGET.expiryMarginMs);
  };

  const attempt = async (refresh: boolean): Promise<Reply | null> => {
    try {
      return await deps.fetch(refresh);
    } catch {
      return null;
    }
  };

  const succeed = (value: WeatherView): void => {
    weather.current = value;
    state.current = "ready";
    if (visible.current) scheduleExpiry(value);
  };

  const fail = (): void => {
    weather.current = null;
    state.current = "failed";
    if (visible.current) schedule(WEATHER_WIDGET.failureRetryMs);
  };

  const apply = (reply: Reply | null): void => {
    if (reply?.ok === true) return succeed(reply.value);
    fail();
  };

  const load = async (refresh: boolean): Promise<void> => {
    if (!visible.current || inflight.current === requestNo.current) return;
    const mine = requestNo.current;
    inflight.current = mine;
    emit();
    const reply = await attempt(refresh);
    if (mine !== requestNo.current) return;
    inflight.current = null;
    apply(reply);
    emit();
  };

  const resume = (): void => {
    const value = weather.current;
    if (value === null || deps.now() - Date.parse(value.fetchedAt) > WEATHER.cacheMs) {
      void load(false);
      return;
    }
    scheduleExpiry(value);
  };

  return {
    setVisible: (next) => {
      if (visible.current === next) return;
      visible.current = next;
      if (!next) return cancelTimer();
      resume();
    },
    setPlace: (next) => {
      const before = place.current;
      place.current = next;
      if (before !== null && samePlace(before, next)) return;
      weather.current = null;
      state.current = "loading";
      requestNo.current += 1;
      cancelTimer();
      if (visible.current) {
        void load(false);
        return;
      }
      emit();
    },
    refresh: () => {
      void load(true);
    },
    retry: () => {
      void load(false);
    },
    current: () => ({ state: state.current, weather: weather.current }),
  };
};
