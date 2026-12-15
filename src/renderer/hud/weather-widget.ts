import { UI_ATTRIBUTE, UI_MARKS, UI_MESSAGES } from "../../contract/types";
import type { WeatherHour, WeatherView, WeatherWidgetState } from "../../contract/types";
import { createIcon } from "./icons";

type Attributes = Readonly<Record<string, string>>;
type Child = Node | string;
type Handlers = { onRefresh(): void; onRetry(): void; onPopoverOpen(): void };
type View = { readonly state: WeatherWidgetState; readonly weather: WeatherView | null; readonly refreshing: boolean };
type Shown =
  | { readonly kind: "loading" }
  | { readonly kind: "failed" }
  | { readonly kind: "ready"; readonly weather: WeatherView };

const LABELS = {
  widget: "天気",
  popover: "天気の詳細",
  humidity: "湿度",
  precipitation: "降水",
  fetched: "取得",
  hourSuffix: "時",
} as const;

const pad = (value: number): string => String(value).padStart(2, "0");

const clockOf = (iso: string): string => {
  const date = new Date(iso);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const degrees = (tempC: number): string => `${tempC}°C`;

const nodesOf = (doc: Document, children: readonly Child[]): readonly Node[] =>
  children.map((child) => (typeof child === "string" ? doc.createTextNode(child) : child));

const make = <K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  attributes: Attributes = {},
  children: readonly Child[] = [],
): HTMLElementTagNameMap[K] => {
  const element = doc.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...nodesOf(doc, children));
  return element;
};

const setText = (doc: Document, element: HTMLElement, text: string | null): void => {
  element.toggleAttribute("hidden", text === null);
  element.replaceChildren(...nodesOf(doc, text === null ? [] : [text]));
};

const shownOf = (view: View): Shown => {
  switch (view.state) {
    case "ready":
      return view.weather === null ? { kind: "loading" } : { kind: "ready", weather: view.weather };
    case "failed":
      return { kind: "failed" };
    case "loading":
      return { kind: "loading" };
  }
};

const labelOf = (shown: Shown): string => {
  switch (shown.kind) {
    case "ready":
      return `${LABELS.widget} ${shown.weather.city} ${shown.weather.condition} ${degrees(shown.weather.tempC)}`;
    case "failed":
      return UI_MESSAGES.weatherFailed;
    case "loading":
      return UI_MESSAGES.weatherLoading;
  }
};

const widgetBody = (doc: Document, shown: Shown): readonly Child[] => {
  switch (shown.kind) {
    case "ready":
      return [
        createIcon(doc, shown.weather.icon),
        make(doc, "span", { class: "weather-temp" }, [degrees(shown.weather.tempC)]),
        make(doc, "span", { class: "weather-condition" }, [shown.weather.condition]),
        make(doc, "span", { class: "weather-city" }, [shown.weather.city]),
      ];
    case "failed":
      return [UI_MESSAGES.weatherFailedShort];
    case "loading":
      return [UI_MESSAGES.weatherLoading];
  }
};

const hourItem = (doc: Document, hour: WeatherHour): HTMLElement =>
  make(doc, "li", { "data-hour": String(hour.hour) }, [
    make(doc, "span", {}, [`${hour.hour}${LABELS.hourSuffix}`]),
    createIcon(doc, hour.icon),
    make(doc, "span", {}, [degrees(hour.tempC)]),
    make(doc, "span", {}, [`${LABELS.precipitation} ${hour.precipPct}%`]),
  ]);

const popoverBody = (doc: Document, shown: Shown): readonly Child[] => {
  switch (shown.kind) {
    case "ready":
      return [
        make(doc, "p", { class: "weather-city" }, [shown.weather.city]),
        make(doc, "p", { class: "weather-condition" }, [shown.weather.condition]),
        make(doc, "p", { class: "weather-temp" }, [degrees(shown.weather.tempC)]),
        make(doc, "ul", { class: "weather-hours" }, shown.weather.hourly.map((hour) => hourItem(doc, hour))),
      ];
    case "failed":
      return [make(doc, "p", {}, [UI_MESSAGES.weatherFailed])];
    case "loading":
      return [make(doc, "p", {}, [UI_MESSAGES.weatherLoading])];
  }
};

export const createWeatherWidget = (
  slot: HTMLElement,
  handlers: Handlers,
): { render(view: View): void; closePopover(): void; isPopoverOpen(): boolean } => {
  const doc = slot.ownerDocument;

  const widget = make(doc, "button", {
    type: "button",
    [UI_ATTRIBUTE]: UI_MARKS.weatherWidget,
    "aria-haspopup": "dialog",
    "aria-expanded": "false",
    "aria-controls": UI_MARKS.weatherPopover,
  });
  const retry = make(doc, "button", { type: "button", [UI_ATTRIBUTE]: UI_MARKS.weatherRetry }, [UI_MESSAGES.weatherRetry]);
  const content = make(doc, "div");
  const humidity = make(doc, "span");
  const fetched = make(doc, "span");
  const refresh = make(doc, "button", { type: "button", [UI_ATTRIBUTE]: UI_MARKS.weatherRefresh }, [UI_MESSAGES.weatherRefresh]);
  const meta = make(doc, "p", { class: "weather-meta" }, [humidity, fetched, refresh]);
  const popover = make(
    doc,
    "div",
    { [UI_ATTRIBUTE]: UI_MARKS.weatherPopover, id: UI_MARKS.weatherPopover, role: "dialog", "aria-label": LABELS.popover },
    [content, meta],
  );

  const isOpen = (): boolean => widget.getAttribute("aria-expanded") === "true";

  const setOpen = (open: boolean): void => {
    widget.setAttribute("aria-expanded", String(open));
    popover.toggleAttribute("hidden", !open);
  };

  const syncRetry = (failed: boolean): void => {
    if (!failed) return retry.remove();
    if (retry.parentElement === null) widget.before(retry);
  };

  const syncMeta = (shown: boolean): void => {
    if (!shown) return meta.remove();
    if (meta.parentElement === null) popover.append(meta);
  };

  widget.addEventListener("click", () => {
    if (isOpen()) return setOpen(false);
    setOpen(true);
    handlers.onPopoverOpen();
  });
  retry.addEventListener("click", () => handlers.onRetry());
  refresh.addEventListener("click", () => handlers.onRefresh());
  doc.addEventListener("pointerdown", (event) => {
    const inside = event.target instanceof Node && (popover.contains(event.target) || widget.contains(event.target));
    if (isOpen() && !inside) setOpen(false);
  });
  doc.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.isComposing || !isOpen()) return;
    setOpen(false);
    widget.focus();
  });

  const render = (view: View): void => {
    const shown = shownOf(view);
    const weather = shown.kind === "ready" ? shown.weather : null;
    widget.setAttribute("aria-label", labelOf(shown));
    widget.replaceChildren(...nodesOf(doc, widgetBody(doc, shown)));
    syncRetry(shown.kind === "failed");
    content.replaceChildren(...nodesOf(doc, popoverBody(doc, shown)));
    setText(doc, humidity, weather === null ? null : `${LABELS.humidity} ${weather.humidityPct}%`);
    setText(doc, fetched, weather === null ? null : `${LABELS.fetched} ${clockOf(weather.fetchedAt)}`);
    syncMeta(shown.kind !== "loading");
    refresh.toggleAttribute("disabled", view.refreshing);
  };

  setOpen(false);
  render({ state: "loading", weather: null, refreshing: false });
  slot.append(widget);
  doc.body.append(popover);

  return { render, closePopover: () => setOpen(false), isPopoverOpen: isOpen };
};
