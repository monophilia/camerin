import { describe, expect, it, vi } from "vitest";
import { UI_ATTRIBUTE, UI_MARKS, UI_MESSAGES, WEATHER } from "../../../src/contract/types";
import type { WeatherHour, WeatherView, WeatherWidgetState } from "../../../src/contract/types";
import { createWeatherWidget } from "../../../src/renderer/hud/weather-widget";

const selectorOf = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

const hourly = (hour: number, index: number): WeatherHour => ({
  hour,
  condition: "晴れ",
  icon: "clear",
  tempC: 14 + index,
  precipPct: 10 * index,
});

const READY: WeatherView = {
  city: "東京",
  condition: "晴れ",
  icon: "mostly-clear",
  tempC: 18,
  humidityPct: 55,
  hourly: WEATHER.hourlyHours.map(hourly),
  fetchedAt: new Date(2026, 11, 15, 14, 5).toISOString(),
};

const mount = () => {
  const root = document.createElement("div");
  const slot = document.createElement("div");
  slot.classList.add("weather-slot");
  root.append(slot);
  document.body.replaceChildren(root);
  const handlers = { onRefresh: vi.fn(), onRetry: vi.fn(), onPopoverOpen: vi.fn() };
  const widget = createWeatherWidget(slot, handlers);
  const render = (state: WeatherWidgetState, weather: WeatherView | null = null, refreshing = false): void => {
    widget.render({ state, weather, refreshing });
  };
  const find = <T extends Element>(mark: string): T | null => document.querySelector<T>(selectorOf(mark));
  const textIn = (scope: ParentNode | null, selector: string): string | null => scope?.querySelector(selector)?.textContent ?? null;
  return { root, slot, widget, handlers, render, find, textIn };
};

const pressEscape = (): void => {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
};

describe("天気ウィジェットの表示", () => {
  it("th-widget-loading: 取得中は「天気を取得中」を出し、再試行のボタンは無い", () => {
    const { root, render, find } = mount();
    render("loading");
    expect({
      text: find(UI_MARKS.weatherWidget)?.textContent,
      retry: root.querySelectorAll(selectorOf(UI_MARKS.weatherRetry)).length,
    }).toEqual({ text: "天気を取得中", retry: 0 });
  });

  it("th-widget-ready: 取得できたら、アイコン・気温・状態・都市名を出す", () => {
    const { render, find, textIn } = mount();
    render("ready", READY);
    const widget = find(UI_MARKS.weatherWidget);
    expect({
      icon: widget?.querySelectorAll("svg").length,
      text: [".weather-temp", ".weather-condition", ".weather-city"].map((selector) => textIn(widget, selector)),
    }).toEqual({ icon: 1, text: ["18°C", "晴れ", "東京"] });
  });

  it("th-widget-failed: 失敗したら「取得失敗」と再試行のボタンを出し、押すと再試行を知らせる", () => {
    const { handlers, render, find } = mount();
    render("failed");
    find<HTMLButtonElement>(UI_MARKS.weatherRetry)?.click();
    expect({
      text: find(UI_MARKS.weatherWidget)?.textContent,
      retries: handlers.onRetry.mock.calls.length,
    }).toEqual({ text: UI_MESSAGES.weatherFailedShort, retries: 1 });
  });

  it("th-weather-in-bar: 天気ウィジェットは渡された置き場の中に在り、failed の時は「取得失敗」と、ウィジェットの前に再試行のボタンが在る", () => {
    const { slot, render, find } = mount();
    render("failed");
    const widget = find(UI_MARKS.weatherWidget);
    expect([
      slot.contains(widget),
      [...slot.children].map((child) => child.getAttribute(UI_ATTRIBUTE)),
      widget?.textContent,
    ]).toEqual([true, ["weather-retry", "weather-widget"], "取得失敗"]);
    render("ready", READY);
    expect([...slot.children].map((child) => child.getAttribute(UI_ATTRIBUTE))).toEqual(["weather-widget"]);
  });

  it("失敗の後に取得できたら、再試行のボタンは外れる", () => {
    const { root, render } = mount();
    render("failed");
    render("ready", READY);
    expect(root.querySelectorAll(selectorOf(UI_MARKS.weatherRetry)).length).toBe(0);
  });

  it("th-widget-text-safe: 都市名にタグの文字が在っても、文字として出る", () => {
    const { render, find, textIn } = mount();
    const city = "<img src=x onerror=1>";
    render("ready", { ...READY, city });
    find<HTMLButtonElement>(UI_MARKS.weatherWidget)?.click();
    const popover = find(UI_MARKS.weatherPopover);
    expect(document.querySelector("img")).toBeNull();
    expect([textIn(find(UI_MARKS.weatherWidget), ".weather-city"), textIn(popover, ".weather-city")]).toEqual([city, city]);
  });
});

describe("天気の詳細", () => {
  it("th-widget-popover: ウィジェットを押すと直下に詳細が開き、5 つの時刻・湿度・取得した時刻を出し、開いたことを 1 回知らせる", () => {
    const { handlers, render, find, textIn } = mount();
    render("ready", READY);
    const widget = find<HTMLButtonElement>(UI_MARKS.weatherWidget);
    const before = widget?.getAttribute("aria-expanded");
    widget?.click();
    const popover = find(UI_MARKS.weatherPopover);
    const meta = textIn(popover, ".weather-meta");
    expect({
      hours: Array.from(popover?.querySelectorAll("li[data-hour]") ?? [], (item) => item.getAttribute("data-hour")),
      humidity: meta?.match(/\d+%/)?.[0],
      fetched: meta?.match(/\d{1,2}:\d{2}/)?.[0],
      opened: handlers.onPopoverOpen.mock.calls.length,
    }).toEqual({ hours: ["9", "12", "15", "18", "21"], humidity: "55%", fetched: "14:05", opened: 1 });
    expect([before, widget?.getAttribute("aria-expanded"), popover?.getAttribute("role")]).toEqual(["false", "true", "dialog"]);
  });

  it("取得中の詳細は、取得中の文言だけを出し、更新のボタンは無い", () => {
    const { render, find } = mount();
    render("loading");
    find<HTMLButtonElement>(UI_MARKS.weatherWidget)?.click();
    expect([find(UI_MARKS.weatherPopover)?.textContent, find(UI_MARKS.weatherRefresh)]).toEqual([UI_MESSAGES.weatherLoading, null]);
  });

  it("失敗の詳細は、失敗の文言と更新のボタンを出す", () => {
    const { render, find } = mount();
    render("failed");
    find<HTMLButtonElement>(UI_MARKS.weatherWidget)?.click();
    const popover = find(UI_MARKS.weatherPopover);
    expect([popover?.textContent?.includes(UI_MESSAGES.weatherFailed), find(UI_MARKS.weatherRefresh) !== null]).toEqual([true, true]);
  });

  it("th-widget-refresh: 更新のボタンを押すと更新を知らせ、取得中は押せない", () => {
    const { handlers, render, find } = mount();
    render("ready", READY);
    find<HTMLButtonElement>(UI_MARKS.weatherWidget)?.click();
    find<HTMLButtonElement>(UI_MARKS.weatherRefresh)?.click();
    const refreshes = handlers.onRefresh.mock.calls.length;
    render("ready", READY, true);
    expect({
      refreshes,
      disabledWhileRefreshing: find<HTMLButtonElement>(UI_MARKS.weatherRefresh)?.disabled,
    }).toEqual({ refreshes: 1, disabledWhileRefreshing: true });
  });

  it("th-widget-close: 詳細は、外側のクリックと Esc で閉じ、描き直しでは閉じない", () => {
    const { widget, render, find } = mount();
    render("ready", READY);
    find<HTMLButtonElement>(UI_MARKS.weatherWidget)?.click();
    render("ready", { ...READY, tempC: 19 });
    const afterRender = widget.isPopoverOpen();
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    const afterOutside = widget.isPopoverOpen();
    find<HTMLButtonElement>(UI_MARKS.weatherWidget)?.click();
    pressEscape();
    const afterEscape = widget.isPopoverOpen();
    expect({ afterRender, afterOutside, afterEscape }).toEqual({ afterRender: true, afterOutside: false, afterEscape: false });
    expect(document.activeElement).toBe(find(UI_MARKS.weatherWidget));
  });

  it("詳細の中のクリックでは閉じず、closePopover で閉じる", () => {
    const { widget, render, find } = mount();
    render("ready", READY);
    find<HTMLButtonElement>(UI_MARKS.weatherWidget)?.click();
    find(UI_MARKS.weatherPopover)?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    const afterInside = widget.isPopoverOpen();
    widget.closePopover();
    expect([afterInside, widget.isPopoverOpen()]).toEqual([true, false]);
  });
});
