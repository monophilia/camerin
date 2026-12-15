import { WEATHER } from "../../contract/types";
import type { FeedFailure, Result, Settings, WeatherView } from "../../contract/types";

type Place = Settings["weather"];
type Reply = Result<WeatherView, FeedFailure>;

export interface WeatherPorts {
  fetch(place: Place): Promise<Reply>;
  now(): number;
  onSpeechWeather(view: WeatherView | null): void;
}

export interface WeatherService {
  get(refresh: boolean): Promise<Reply>;
  setPlace(place: Place): void;
}

type Held = { readonly value: WeatherView; readonly at: number };
type Inflight = { readonly generation: number; readonly promise: Promise<Reply> };

type State = {
  readonly place: Place;
  readonly generation: number;
  readonly held: Held | null;
  readonly startedAt: number | null;
  readonly failure: FeedFailure | null;
  readonly inflight: Inflight | null;
};

const samePlace = (a: Place, b: Place): boolean =>
  a.latitude === b.latitude && a.longitude === b.longitude && a.cityLabel === b.cityLabel;

export const createWeatherService = (ports: WeatherPorts, initial: Place): WeatherService => {
  const stateRef: { current: State } = {
    current: { place: initial, generation: 0, held: null, startedAt: null, failure: null, inflight: null },
  };

  const freshValue = (state: State, at: number): WeatherView | null =>
    state.held !== null && at - state.held.at <= WEATHER.cacheMs ? state.held.value : null;

  const withinMinInterval = (state: State, at: number): boolean =>
    state.startedAt !== null && at - state.startedAt <= WEATHER.refreshMinIntervalMs;

  const release = (generation: number): void => {
    const { inflight } = stateRef.current;
    if (inflight === null || inflight.generation !== generation) return;
    stateRef.current = { ...stateRef.current, inflight: null };
  };

  const commit = (result: Reply): Reply => {
    stateRef.current = result.ok
      ? { ...stateRef.current, held: { value: result.value, at: ports.now() }, failure: null }
      : { ...stateRef.current, held: null, failure: result.code };
    ports.onSpeechWeather(result.ok ? result.value : null);
    return result;
  };

  const load = async (generation: number, place: Place): Promise<Reply> => {
    const result = await ports.fetch(place).finally(() => {
      release(generation);
    });
    return generation === stateRef.current.generation ? commit(result) : get(false);
  };

  const startFetch = (): Promise<Reply> => {
    const { generation, place } = stateRef.current;
    const startedAt = ports.now();
    const promise = load(generation, place);
    stateRef.current = { ...stateRef.current, startedAt, inflight: { generation, promise } };
    return promise;
  };

  const get = (refresh: boolean): Promise<Reply> => {
    const state = stateRef.current;
    if (state.inflight !== null && state.inflight.generation === state.generation) return state.inflight.promise;
    const at = ports.now();
    const fresh = freshValue(state, at);
    if (fresh !== null && (!refresh || withinMinInterval(state, at))) return Promise.resolve({ ok: true, value: fresh });
    if (fresh === null && state.failure !== null && withinMinInterval(state, at)) {
      return Promise.resolve({ ok: false, code: state.failure });
    }
    return startFetch();
  };

  const setPlace = (place: Place): void => {
    const state = stateRef.current;
    if (samePlace(state.place, place)) return;
    stateRef.current = {
      ...state,
      place,
      generation: state.generation + 1,
      held: null,
      startedAt: null,
      failure: null,
    };
    ports.onSpeechWeather(null);
  };

  return { get, setPlace };
};
