import { describe, expect, it } from "vitest";
import { WEATHER, WEATHER_WIDGET } from "../../../src/contract/types";
import type { FeedFailure, RelayFailure, Result, Settings, WeatherView, WeatherWidgetState } from "../../../src/contract/types";
import { createWeatherSession } from "../../../src/renderer/app/weather-session";

type Reply = Result<WeatherView, FeedFailure | RelayFailure>;
type Place = Settings["weather"];
type Call = { readonly refresh: boolean; readonly number: number; readonly nowMs: number };
type Pending = { readonly resolve: (reply: Reply) => void };

const START_MS = Date.UTC(2026, 11, 15, 0, 0, 0);

const TOKYO: Place = { latitude: 35.68, longitude: 139.76, cityLabel: "東京" };
const OSAKA: Place = { latitude: 34.69, longitude: 135.5, cityLabel: "大阪" };

const viewAt = (fetchedMs: number, city = "東京"): WeatherView => ({
  city,
  condition: "晴れ",
  icon: "clear",
  tempC: 12,
  humidityPct: 40,
  hourly: [],
  fetchedAt: new Date(fetchedMs).toISOString(),
});

const fetchedNow = ({ nowMs }: Call): Reply => ({ ok: true, value: viewAt(nowMs) });

const flush = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const mount = (script: (call: Call) => Reply | Promise<Reply>) => {
  const clock = { nowMs: START_MS };
  const timers = new Map<number, { readonly at: number; readonly run: () => void }>();
  const handles = { next: 1 };
  const calls: boolean[] = [];
  const session = createWeatherSession({
    fetch: (refresh) => {
      calls.push(refresh);
      return Promise.resolve(script({ refresh, number: calls.length, nowMs: clock.nowMs }));
    },
    now: () => clock.nowMs,
    setTimer: (callback, ms) => {
      const handle = handles.next;
      handles.next += 1;
      timers.set(handle, { at: clock.nowMs + ms, run: callback });
      return handle;
    },
    clearTimer: (handle) => {
      timers.delete(handle);
    },
    onChange: () => undefined,
  });
  const earliest = (limitMs: number) =>
    [...timers.entries()].filter(([, timer]) => timer.at <= limitMs).sort(([, a], [, b]) => a.at - b.at)[0];
  const advance = async (ms: number): Promise<void> => {
    const limitMs = clock.nowMs + ms;
    for (let due = earliest(limitMs); due !== undefined; due = earliest(limitMs)) {
      timers.delete(due[0]);
      clock.nowMs = Math.max(clock.nowMs, due[1].at);
      due[1].run();
      await flush();
    }
    clock.nowMs = limitMs;
  };
  return { session, calls, timers, advance, clock };
};

const mountPending = () => {
  const pending: Pending[] = [];
  const harness = mount(
    () =>
      new Promise<Reply>((resolve) => {
        pending.push({ resolve });
      }),
  );
  return { ...harness, pending };
};

describe("天気の取得の判断", () => {
  it("th-wsession-hidden: 見えない間は取らず、予約も持たない。期限が過ぎてから見えるようになると取り直す", async () => {
    const { session, calls, timers, advance } = mount(fetchedNow);
    session.setPlace(TOKYO);
    await advance(WEATHER.cacheMs * 2);
    const callsAtStart = calls.length;
    const timersAtStart = timers.size;
    session.setVisible(true);
    await flush();
    const afterFirstShow = calls.length;
    session.setVisible(false);
    await advance(WEATHER.cacheMs * 2);
    const callsAfterHide = calls.length - afterFirstShow;
    const timersAfterHide = timers.size;
    session.setVisible(true);
    await flush();
    expect({
      callsWhileHidden: callsAtStart + callsAfterHide,
      timersWhileHidden: timersAtStart + timersAfterHide,
      callsAfterShow: calls.length,
    }).toEqual({ callsWhileHidden: 0, timersWhileHidden: 0, callsAfterShow: 2 });
  });

  it("th-wsession-hidden: 見えなくなった時点で、取り直しの予約が取り消される", async () => {
    const { session, timers } = mount(fetchedNow);
    session.setVisible(true);
    await flush();
    const timersWhileVisible = timers.size;
    session.setVisible(false);
    expect([timersWhileVisible, timers.size]).toEqual([1, 0]);
  });

  it("th-wsession-expiry: 見えるようになると取って ready になり、取得時刻 + 30 分 + 1 秒が来た時に取り直す（30 分ちょうどでは取り直さない）", async () => {
    const { session, calls, advance } = mount(fetchedNow);
    session.setVisible(true);
    await flush();
    const stateAfterShow = session.current().state;
    await advance(WEATHER.cacheMs);
    const callsAtCacheMs = calls.length;
    await advance(WEATHER_WIDGET.expiryMarginMs);
    expect([stateAfterShow, callsAtCacheMs, calls.length]).toEqual(["ready", 1, 2]);
  });

  it("th-wsession-stale-reply: 取り直しの応答の取得時刻が前と同じ（main が保持を返した）なら、1 秒後にもう一度取り直す", async () => {
    const { session, calls, advance } = mount(() => ({ ok: true, value: viewAt(START_MS) }));
    session.setVisible(true);
    await flush();
    await advance(WEATHER.cacheMs + WEATHER_WIDGET.expiryMarginMs);
    const callsAfterExpiry = calls.length;
    await advance(WEATHER_WIDGET.expiryMarginMs - 1);
    const callsBeforeOneSecond = calls.length;
    await advance(1);
    expect([callsAfterExpiry, callsBeforeOneSecond, calls.length]).toEqual([2, 2, 3]);
  });

  it("th-wsession-fresh: 期限の中で見えなくして戻しても、取り直さない", async () => {
    const { session, calls, advance } = mount(fetchedNow);
    session.setVisible(true);
    await flush();
    session.setVisible(false);
    await advance(WEATHER.cacheMs / 2);
    session.setVisible(true);
    await flush();
    expect(calls.length).toBe(1);
  });

  it("th-wsession-failure: 失敗したら failed になり、見えている間は 5 分後に取り直す。取得が例外を投げても failed になる", async () => {
    const failing = mount(({ number, nowMs }) => (number === 1 ? { ok: false, code: "feed-network" } : { ok: true, value: viewAt(nowMs) }));
    failing.session.setVisible(true);
    await flush();
    const state = failing.session.current().state;
    await failing.advance(WEATHER_WIDGET.failureRetryMs - 1);
    const callsBeforeRetry = failing.calls.length;
    await failing.advance(1);
    const thrown = createWeatherSession({
      fetch: () => {
        throw new Error("fetch が落ちた");
      },
      now: () => START_MS,
      setTimer: () => 1,
      clearTimer: () => undefined,
      onChange: () => undefined,
    });
    thrown.setVisible(true);
    await flush();
    const rejected = mount(() => Promise.reject(new Error("IPC が落ちた")));
    rejected.session.setVisible(true);
    await flush();
    expect({
      state,
      callsBeforeRetry,
      callsAfterRetry: failing.calls.length,
      stateOnThrow: thrown.current().state,
      stateOnReject: rejected.session.current().state,
    }).toEqual({ state: "failed", callsBeforeRetry: 1, callsAfterRetry: 2, stateOnThrow: "failed", stateOnReject: "failed" });
  });

  it("th-wsession-settings: 地点が変わると、すぐ取得中になって取り直し、古い地点の結果が後から届いても反映しない", async () => {
    const { session, pending } = mountPending();
    session.setPlace(TOKYO);
    session.setVisible(true);
    session.setPlace(OSAKA);
    const stateAfterChange: WeatherWidgetState = session.current().state;
    pending[1]?.resolve({ ok: true, value: viewAt(START_MS, OSAKA.cityLabel) });
    await flush();
    pending[0]?.resolve({ ok: true, value: viewAt(START_MS, TOKYO.cityLabel) });
    await flush();
    expect({ stateAfterChange, finalCity: session.current().weather?.city }).toEqual({
      stateAfterChange: "loading",
      finalCity: "大阪",
    });
  });

  it("th-wsession-place-during-fetch: 取得中に地点が変わると、古い取得の終わりを待たずに新しい地点の取得を始め、古い取得が先に終わっても取得中の表示のまま", async () => {
    const { session, calls, pending } = mountPending();
    session.setPlace(TOKYO);
    session.setVisible(true);
    session.setPlace(OSAKA);
    const callsRightAfterChange = calls.length;
    pending[0]?.resolve({ ok: true, value: viewAt(START_MS, TOKYO.cityLabel) });
    await flush();
    expect({ callsRightAfterChange, stateAfterOldReply: session.current().state }).toEqual({
      callsRightAfterChange: 2,
      stateAfterOldReply: "loading",
    });
  });

  it("th-wsession-refresh: 更新は refresh を true にして取り、再試行は false で取る。取得中の更新は重ねない", async () => {
    const { session, calls, pending } = mountPending();
    session.setVisible(true);
    pending[0]?.resolve({ ok: true, value: viewAt(START_MS) });
    await flush();
    session.refresh();
    session.refresh();
    session.retry();
    pending[1]?.resolve({ ok: true, value: viewAt(START_MS) });
    await flush();
    session.retry();
    expect(calls).toEqual([false, true, false]);
  });
});
