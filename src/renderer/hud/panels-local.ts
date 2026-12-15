import { FIELD_CHAR_LIMITS, STORE_LIMITS, UI_MESSAGES } from "../../contract/types";
import { isHttpsUrl } from "../../shared/https-url";
import {
  type Bounds,
  isWithinBounds,
  LATITUDE_BOUNDS,
  LONGITUDE_BOUNDS,
  PORT_BOUNDS,
  STYLE_BOUNDS,
  VOLUME_BOUNDS,
} from "../../shared/settings-bounds";
import type {
  McpInfo,
  McpServerState,
  NewsItem,
  PanelId,
  ScheduleItem,
  Settings,
  SpeechTrigger,
  StoreData,
  StoreMutation,
  WeatherView,
} from "../../contract/types";

export type LocalPanelView = {
  readonly store: StoreData;
  readonly now: Date;
  readonly weather: WeatherView | null;
  readonly mcp: McpInfo;
};

export type LocalPanelActions = {
  mutate(mutation: StoreMutation): void;
  requestSpeech(trigger: SpeechTrigger): void;
  regenerateToken(): Promise<McpInfo>;
  copyText(text: string): void;
};

type Attributes = Readonly<Record<string, string>>;
type Child = Node | string;

const LABELS = {
  date: "日付",
  time: "時刻",
  title: "題",
  category: "カテゴリ",
  add: "追加",
  remove: "削除",
  claim: "ログインボーナスを受け取る",
  claimed: "受け取り済み",
  streak: "連続ログイン",
  days: "日",
  humidity: "湿度",
  precipitation: "降水",
  hourSuffix: "時",
  voiceEnabled: "読み上げを使う",
  volume: "音量",
  speakerStyle: "話者スタイル",
  enginePath: "エンジンのパス",
  city: "地点の名前",
  latitude: "緯度",
  longitude: "経度",
  feedUrl: "RSS の URL",
  mcpEnabled: "MCP サーバーを使う",
  mcpPort: "ポート",
  mcpUrl: "接続先",
  mcpToken: "トークン",
  reveal: "表示",
  copy: "複写",
  regenerate: "再発行",
  confirmRegenerate: "もう一度押すと再発行します",
  orcaPath: "Orca.app のパス",
  save: "保存",
} as const;

const MESSAGES = { feedNotHttps: "https の URL を入れてください。" } as const;

const SECTIONS = { voice: "読み上げ", weather: "天気", news: "ニュース", mcp: "MCP", orca: "Orca" } as const;

const MCP_STATE_LABELS: Readonly<Record<McpServerState, string>> = {
  disabled: "無効",
  listening: "待ち受け中",
  "port-in-use": "ポートが使用中",
};

const TOKEN_MASK = "••••••••";

const make = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Attributes = {},
  children: readonly Child[] = [],
): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children.map((child) => (typeof child === "string" ? document.createTextNode(child) : child)));
  return element;
};

const labeled = (label: string, control: HTMLElement): HTMLLabelElement =>
  make("label", { class: "field" }, [make("span", {}, [label]), control]);

const checkbox = (name: string, checked: boolean): HTMLInputElement => {
  const element = make("input", { type: "checkbox", name });
  element.toggleAttribute("checked", checked);
  return element;
};

const button = (name: string, label: string, kind: "button" | "submit" = "button"): HTMLButtonElement =>
  make("button", { type: kind, name }, [label]);

const fieldset = (legend: string, children: readonly Child[]): HTMLFieldSetElement =>
  make("fieldset", { class: "panel-fieldset" }, [make("legend", {}, [legend]), ...children]);

const empty = (message: string): HTMLElement => make("p", { class: "panel-empty", role: "status" }, [message]);

const pad = (value: number, width: number): string => String(value).padStart(width, "0");

const localDate = (date: Date): string =>
  `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;

const numberIn = (text: string, bounds: Bounds): number | null => {
  const value = Number(text);
  return text.trim() !== "" && isWithinBounds(value, bounds) ? value : null;
};

const feedProblem = (text: string): string => {
  const url = text.trim();
  return url === "" || isHttpsUrl(url) ? "" : MESSAGES.feedNotHttps;
};

const scheduleRow = (item: ScheduleItem, actions: LocalPanelActions): HTMLElement => {
  const done = checkbox("done", item.done);
  done.addEventListener("change", () => actions.mutate({ op: "schedule.toggle", id: item.id }));
  const remove = button("delete", LABELS.remove);
  remove.setAttribute("aria-label", `${item.title}を${LABELS.remove}`);
  remove.addEventListener("click", () => actions.mutate({ op: "schedule.delete", id: item.id }));
  const meta = [item.date, item.category].filter((part) => part !== "").join(" · ");
  return make("li", { class: "schedule-row", "data-done": String(item.done) }, [
    make("label", { class: "schedule-main" }, [
      done,
      make("span", { class: "schedule-time" }, [item.time]),
      make("span", { class: "schedule-title" }, [item.title]),
    ]),
    make("span", { class: "schedule-meta" }, [meta]),
    remove,
  ]);
};

const schedulePanel = (view: LocalPanelView, actions: LocalPanelActions): readonly HTMLElement[] => {
  const today = localDate(view.now);
  const dateInput = make("input", { type: "date", name: "date", value: today });
  const timeInput = make("input", { type: "time", name: "time" });
  const titleInput = make("input", { type: "text", name: "title", maxlength: String(FIELD_CHAR_LIMITS.title), autocomplete: "off" });
  const categoryInput = make("input", { type: "text", name: "category", maxlength: String(FIELD_CHAR_LIMITS.category), autocomplete: "off" });
  const form = make("form", { class: "panel-form" }, [
    labeled(LABELS.date, dateInput),
    labeled(LABELS.time, timeInput),
    labeled(LABELS.title, titleInput),
    labeled(LABELS.category, categoryInput),
    button("add", LABELS.add, "submit"),
  ]);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const title = titleInput.value.trim();
    if (title === "") return;
    actions.mutate({
      op: "schedule.add",
      date: dateInput.value === "" ? today : dateInput.value,
      time: timeInput.value,
      title,
      category: categoryInput.value.trim(),
    });
    form.reset();
  });
  const rows = view.store.schedule
    .toSorted((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
    .map((item) => scheduleRow(item, actions));
  return [form, make("ul", { class: "panel-list" }, rows)];
};

const newsRow = (item: NewsItem, actions: LocalPanelActions): HTMLElement => {
  const open = make("button", { type: "button", name: "news-item", class: "news-item" }, [
    make("span", { class: "news-tag" }, [item.tag]),
    make("span", { class: "news-title" }, [item.title]),
  ]);
  open.addEventListener("click", () => actions.requestSpeech({ kind: "news-reaction", newsId: item.id }));
  return make("li", {}, [open]);
};

const newsPanel = (view: LocalPanelView, actions: LocalPanelActions): readonly HTMLElement[] =>
  view.store.news.length === 0
    ? [empty(UI_MESSAGES.newsEmpty)]
    : [make("ul", { class: "panel-list" }, view.store.news.toReversed().map((item) => newsRow(item, actions)))];

const weatherPanel = (view: LocalPanelView): readonly HTMLElement[] => {
  const weather = view.weather;
  if (weather === null) return [empty(UI_MESSAGES.weatherFailed)];
  const hours = weather.hourly.map((hour) =>
    make("li", { class: "weather-hour", "data-hour": String(hour.hour) }, [
      make("span", {}, [`${hour.hour}${LABELS.hourSuffix}`]),
      make("span", {}, [hour.condition]),
      make("span", {}, [`${hour.tempC}°C`]),
      make("span", {}, [`${LABELS.precipitation} ${hour.precipPct}%`]),
    ]),
  );
  return [
    make("section", { class: "weather-now" }, [
      make("p", { class: "weather-city" }, [weather.city]),
      make("p", { class: "weather-condition" }, [`${weather.condition} ${weather.tempC}°C`]),
      make("p", { class: "weather-humidity" }, [`${LABELS.humidity} ${weather.humidityPct}%`]),
    ]),
    make("ul", { class: "panel-list" }, hours),
  ];
};

const loginPanel = (view: LocalPanelView, actions: LocalPanelActions): readonly HTMLElement[] => {
  const { lastClaimDate } = view.store.login;
  const { now } = view;
  const yesterday = localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const continued = lastClaimDate === localDate(now) || lastClaimDate === yesterday;
  const streakDays = continued ? view.store.login.streakDays : 0;
  const stampCount = Math.max(0, Math.min(streakDays, STORE_LIMITS.loginStampCells));
  const stamps = Array.from({ length: STORE_LIMITS.loginStampCells }, (_, index) => {
    const stamped = index < stampCount;
    return make("li", { class: "stamp", "data-stamped": String(stamped) }, [stamped ? "★" : String(index + 1)]);
  });
  const claimedToday = lastClaimDate === localDate(now);
  const claim = button("claim", claimedToday ? LABELS.claimed : LABELS.claim);
  claim.toggleAttribute("disabled", claimedToday);
  claim.addEventListener("click", () => {
    actions.mutate({ op: "login.claim" });
    actions.requestSpeech({ kind: "login-claimed" });
  });
  return [
    make("p", { class: "login-streak" }, [`${LABELS.streak} ${streakDays}${LABELS.days}`]),
    make("ol", { class: "stamp-grid" }, stamps),
    claim,
  ];
};

const mcpSection = (info: McpInfo, actions: LocalPanelActions, enabled: HTMLInputElement, port: HTMLInputElement): HTMLFieldSetElement => {
  const latest = { current: info };
  const state = make("span", { class: "mcp-state" });
  const url = make("code", { class: "mcp-url" });
  const token = make("code", { class: "mcp-token" });
  const reveal = button("token-reveal", LABELS.reveal);
  reveal.setAttribute("aria-pressed", "false");
  const copy = button("token-copy", LABELS.copy);
  const regenerate = button("token-regenerate", LABELS.regenerate);

  const sync = (): void => {
    const revealed = reveal.getAttribute("aria-pressed") === "true";
    state.replaceChildren(document.createTextNode(MCP_STATE_LABELS[latest.current.state]));
    url.replaceChildren(document.createTextNode(latest.current.url));
    token.replaceChildren(document.createTextNode(revealed ? latest.current.token : TOKEN_MASK));
  };
  const arm = (armed: boolean): void => {
    regenerate.setAttribute("data-armed", String(armed));
    regenerate.replaceChildren(document.createTextNode(armed ? LABELS.confirmRegenerate : LABELS.regenerate));
  };

  reveal.addEventListener("click", () => {
    reveal.setAttribute("aria-pressed", String(reveal.getAttribute("aria-pressed") !== "true"));
    sync();
  });
  copy.addEventListener("click", () => actions.copyText(latest.current.token));
  regenerate.addEventListener("click", () => {
    if (regenerate.getAttribute("data-armed") !== "true") {
      arm(true);
      return;
    }
    arm(false);
    void actions.regenerateToken().then((renewed) => {
      latest.current = renewed;
      sync();
    });
  });
  regenerate.addEventListener("blur", () => arm(false));
  sync();

  return fieldset(SECTIONS.mcp, [
    make("label", { class: "field-inline" }, [enabled, LABELS.mcpEnabled]),
    labeled(LABELS.mcpPort, port),
    make("p", { class: "mcp-row" }, [make("span", {}, [LABELS.mcpUrl]), state, url]),
    make("p", { class: "mcp-row" }, [make("span", {}, [LABELS.mcpToken]), token]),
    make("div", { class: "mcp-actions" }, [reveal, copy, regenerate]),
  ]);
};

const settingsPanel = (view: LocalPanelView, actions: LocalPanelActions): readonly HTMLElement[] => {
  const current = view.store.settings;
  const voiceEnabled = checkbox("voice-enabled", current.voice.enabled);
  const volume = make("input", {
    type: "range",
    name: "voice-volume",
    min: String(VOLUME_BOUNDS.min),
    max: String(VOLUME_BOUNDS.max),
    step: "0.05",
    value: String(current.voice.volume),
  });
  const style = make("input", {
    type: "number",
    name: "voice-style",
    min: String(STYLE_BOUNDS.min),
    step: "1",
    value: current.voice.speakerStyleId === null ? "" : String(current.voice.speakerStyleId),
  });
  const enginePath = make("input", { type: "text", name: "voice-engine-path", maxlength: String(FIELD_CHAR_LIMITS.enginePath), value: current.voice.enginePath });
  const city = make("input", { type: "text", name: "weather-city", maxlength: String(FIELD_CHAR_LIMITS.cityLabel), value: current.weather.cityLabel });
  const latitude = make("input", {
    type: "number",
    name: "weather-latitude",
    min: String(LATITUDE_BOUNDS.min),
    max: String(LATITUDE_BOUNDS.max),
    step: "any",
    value: String(current.weather.latitude),
  });
  const longitude = make("input", {
    type: "number",
    name: "weather-longitude",
    min: String(LONGITUDE_BOUNDS.min),
    max: String(LONGITUDE_BOUNDS.max),
    step: "any",
    value: String(current.weather.longitude),
  });
  const feeds = Array.from({ length: STORE_LIMITS.feedUrls }, (_, index) => {
    const input = make("input", {
      type: "text",
      name: "feed-url",
      maxlength: String(FIELD_CHAR_LIMITS.feedUrls),
      value: current.news.feedUrls[index] ?? "",
      "aria-label": `${LABELS.feedUrl} ${index + 1}`,
    });
    input.addEventListener("input", () => input.setCustomValidity(feedProblem(input.value)));
    return input;
  });
  const mcpEnabled = checkbox("mcp-enabled", current.mcp.enabled);
  const mcpPort = make("input", { type: "number", name: "mcp-port", min: String(PORT_BOUNDS.min), max: String(PORT_BOUNDS.max), step: "1", value: String(current.mcp.port) });
  const orcaPath = make("input", { type: "text", name: "orca-app-path", maxlength: String(FIELD_CHAR_LIMITS.appPath), value: current.orca.appPath });

  const collect = (): Settings => ({
    voice: {
      enabled: voiceEnabled.checked,
      volume: numberIn(volume.value, VOLUME_BOUNDS) ?? current.voice.volume,
      engine: current.voice.engine,
      enginePath: enginePath.value.trim(),
      speakerStyleId: style.value.trim() === "" ? null : (numberIn(style.value, STYLE_BOUNDS) ?? current.voice.speakerStyleId),
    },
    weather: {
      latitude: numberIn(latitude.value, LATITUDE_BOUNDS) ?? current.weather.latitude,
      longitude: numberIn(longitude.value, LONGITUDE_BOUNDS) ?? current.weather.longitude,
      cityLabel: city.value.trim(),
    },
    news: { feedUrls: feeds.map((input) => input.value.trim()).filter((url) => url !== "") },
    mcp: { enabled: mcpEnabled.checked, port: numberIn(mcpPort.value, PORT_BOUNDS) ?? current.mcp.port },
    orca: { appPath: orcaPath.value.trim() },
  });

  const form = make("form", { class: "panel-form settings-form" }, [
    fieldset(SECTIONS.voice, [
      make("label", { class: "field-inline" }, [voiceEnabled, LABELS.voiceEnabled]),
      labeled(LABELS.volume, volume),
      labeled(LABELS.speakerStyle, style),
      labeled(LABELS.enginePath, enginePath),
    ]),
    fieldset(SECTIONS.weather, [
      labeled(LABELS.city, city),
      labeled(LABELS.latitude, latitude),
      labeled(LABELS.longitude, longitude),
    ]),
    fieldset(SECTIONS.news, feeds),
    mcpSection(view.mcp, actions, mcpEnabled, mcpPort),
    fieldset(SECTIONS.orca, [labeled(LABELS.orcaPath, orcaPath)]),
    button("save", LABELS.save, "submit"),
  ]);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    for (const input of feeds) input.setCustomValidity(feedProblem(input.value));
    const invalidFeed = feeds.find((input) => !input.validity.valid);
    if (invalidFeed !== undefined) {
      invalidFeed.reportValidity();
      return;
    }
    actions.mutate({ op: "settings.update", settings: collect() });
  });
  return [form];
};

export const renderLocalPanel = (panel: PanelId, view: LocalPanelView, actions: LocalPanelActions): readonly HTMLElement[] => {
  switch (panel) {
    case "schedule":
      return schedulePanel(view, actions);
    case "news":
      return newsPanel(view, actions);
    case "weather":
      return weatherPanel(view);
    case "login":
      return loginPanel(view, actions);
    case "settings":
      return settingsPanel(view, actions);
    case "tasks":
    case "requests":
    case "notices":
      return [];
  }
};
