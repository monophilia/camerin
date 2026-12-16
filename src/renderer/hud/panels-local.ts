import {
  CONNECTION_MODES,
  DEFAULT_MODEL,
  FIELD_CHAR_LIMITS,
  FRAMING_PREFERENCES,
  MODEL_PROBLEM_MESSAGES,
  POSTAL,
  PREFECTURES,
  SETTINGS_TAB_IDS,
  STORE_LIMITS,
  TTS_ENGINE_IDS,
  TTS_FAILURE_MESSAGES,
  TTS_PHASE_MESSAGES,
  UI_ATTRIBUTE,
  UI_MARKS,
  UI_MESSAGES,
} from "../../contract/types";
import { isHttpsUrl } from "../../shared/https-url";
import { type Bounds, isWithinBounds, PORT_BOUNDS, STYLE_BOUNDS, VOLUME_BOUNDS } from "../../shared/settings-bounds";
import { prefectureOf } from "../../shared/weather-place";
import { todoPanel } from "./panel-todo";
import type {
  ActiveModel,
  ConnectionConfig,
  ConnectionFailure,
  ConnectionMode,
  FramingPreference,
  McpInfo,
  McpServerState,
  ModelCatalog,
  ModelEntry,
  ModelRef,
  NewsItem,
  OrcaLinkState,
  OrcaSendTodoRequest,
  PanelId,
  PlaceCandidate,
  PostalFailure,
  RelayConnectionState,
  RelayFailure,
  Result,
  ScheduleItem,
  Settings,
  SettingsTabId,
  SpeechTrigger,
  StoreData,
  StoreMutation,
  TtsEngineId,
  TtsInstallPhase,
  TtsInstallStatus,
  TtsInstalledPaths,
} from "../../contract/types";

export type PostalSearch =
  | { readonly phase: "idle" }
  | { readonly phase: "searching" }
  | { readonly phase: "failed"; readonly code: PostalFailure | RelayFailure }
  | { readonly phase: "choose"; readonly candidates: readonly PlaceCandidate[] };

export type VoiceTestState =
  | { readonly phase: "idle" }
  | { readonly phase: "running" }
  | { readonly phase: "played"; readonly engine: TtsEngineId }
  | { readonly phase: "unavailable" }
  | { readonly phase: "muted" }
  | { readonly phase: "save-failed" };

export type LocalPanelView = {
  readonly store: StoreData;
  readonly now: Date;
  readonly mcp: McpInfo;
  readonly link: OrcaLinkState;
  readonly ttsInstall: TtsInstallStatus;
  readonly ttsConsent: boolean;
  readonly postal: PostalSearch;
  readonly models: { readonly catalog: ModelCatalog | null; readonly active: ActiveModel | null; readonly reloading: boolean };
  readonly canOpenModelsFolder: boolean;
  readonly narrow: boolean;
  readonly selectedNewsId: string | null;
  readonly newsDetailOpen: boolean;
  readonly settingsTab: SettingsTabId;
  readonly voiceTest: VoiceTestState;
  readonly connection: {
    readonly config: ConnectionConfig | null;
    readonly state: RelayConnectionState;
    readonly localSupported: boolean;
    readonly error: ConnectionFailure | null;
  };
};

export type LocalPanelContent = { readonly heading: HTMLElement | null; readonly body: readonly HTMLElement[] };

export type LocalPanelActions = {
  mutate(mutation: StoreMutation): void;
  sendTodo(request: OrcaSendTodoRequest): Promise<boolean>;
  requestSpeech(trigger: SpeechTrigger): void;
  regenerateToken(): Promise<McpInfo>;
  copyText(text: string): void;
  hideWindow(): void;
  lookupPostal(input: string): void;
  savePlace(weather: Settings["weather"]): void;
  ttsInstallStart(): void;
  ttsInstallCancel(): void;
  ttsInstallRemove(): void;
  setTtsConsent(consent: boolean): void;
  selectModel(ref: ModelRef): void;
  reloadModels(): void;
  openModelFolder(): void;
  selectNews(id: string | null): void;
  reactNews(id: string): void;
  openNewsLink(url: string): void;
  selectSettingsTab(tab: SettingsTabId): void;
  testVoice(voice: Settings["voice"]): void;
  saveConnection(config: ConnectionConfig): void;
};

export type TtsInstallActions = Pick<LocalPanelActions, "ttsInstallStart" | "ttsInstallCancel" | "ttsInstallRemove" | "setTtsConsent">;

type Attributes = Readonly<Record<string, string>>;
type Child = Node | string;

export const VOICE_ENABLED_FIELD = "voice-enabled";

const PLACE_FORM_MARK = "place-form";
const TTS_INSTALL_MARK = "tts-install";
const BYTES_PER_MEGABYTE = 1_000_000;

const LABELS = {
  date: "日付",
  time: "時刻",
  title: "題",
  category: "カテゴリ",
  add: "追加",
  remove: "削除",
  framing: "画角",
  voiceEnabled: "読み上げを使う",
  volume: "音量",
  speakerStyle: "話者スタイル",
  ttsEngine: "音声エンジン",
  enginePath: "エンジンのパス",
  irodoriVoicePath: "Irodori-TTS の声のファイル（.voice.gguf）のパス",
  irodoriBinaryPath: "Irodori-TTS の実行ファイルのパス",
  irodoriModelPath: "Irodori-TTS のモデルのパス",
  currentPlace: "いまの地点",
  prefecture: "都道府県",
  postal: "郵便番号",
  postalSearch: "検索",
  candidates: "候補",
  ttsInstallTitle: "Irodori-TTS の導入",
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
  botName: "ボットの名前",
  botNameHint: "空のときは、先頭のボットを使います。",
  irodoriBinaryHint: "空欄のときは導入済みの実行ファイルを自動で使います（別の実行ファイルを使うときだけ入力）。",
  irodoriModelHint: "空欄のときは導入済みのモデルを自動で使います（別のモデルを使うときだけ入力）。",
  irodoriVoiceHint: "空欄のときはモデルまかせの声で読み上げます（.voice.gguf を作ったときだけ入力）。",
  installedPrefix: "導入済み: ",
  save: "保存",
  settingsTabs: "設定の項目",
  connectionMode: "接続先",
} as const;

const MESSAGES = { feedNotHttps: "https の URL を入れてください。" } as const;

const TAB_LABELS: Readonly<Record<SettingsTabId, string>> = {
  weather: "天気",
  voice: "音声",
  display: "表示",
  news: "ニュース",
  mcp: "MCP",
  orca: "Orca",
  connection: UI_MESSAGES.connectionTab,
};

const ENGINE_ATTRIBUTE = "data-engine";

const TAB_KEYS: Readonly<Record<string, (index: number, count: number) => number>> = {
  ArrowRight: (index, count) => (index + 1) % count,
  ArrowLeft: (index, count) => (index - 1 + count) % count,
  Home: () => 0,
  End: (_index, count) => count - 1,
};

const ENGINE_LABELS: Readonly<Record<TtsEngineId, string>> = {
  aivis: UI_MESSAGES.ttsEngineAivis,
  irodori: UI_MESSAGES.ttsEngineIrodori,
};

const POSTAL_FAILURE_MESSAGES: Readonly<Record<PostalFailure | RelayFailure, string>> = {
  "postal-invalid": UI_MESSAGES.postalInvalid,
  "postal-not-found": UI_MESSAGES.postalNotFound,
  "postal-network": UI_MESSAGES.postalFailed,
  "postal-timeout": UI_MESSAGES.postalFailed,
  "postal-too-large": UI_MESSAGES.postalFailed,
  "postal-bad-response": UI_MESSAGES.postalFailed,
  "relay-unauthorized": UI_MESSAGES.postalFailed,
  "relay-unreachable": UI_MESSAGES.postalFailed,
  "relay-bad-response": UI_MESSAGES.postalFailed,
  "relay-invalid-payload": UI_MESSAGES.postalFailed,
  "relay-not-configured": UI_MESSAGES.postalFailed,
};

const CONNECTION_MODE_LABELS: Readonly<Record<ConnectionMode, string>> = {
  local: UI_MESSAGES.connectionLocal,
  remote: UI_MESSAGES.connectionRemote,
};

const CONNECTION_STATE_MESSAGES: Readonly<Record<RelayConnectionState, string>> = {
  connecting: UI_MESSAGES.connectionStateConnecting,
  open: UI_MESSAGES.connectionStateOpen,
  reconnecting: UI_MESSAGES.connectionStateReconnecting,
  unauthorized: UI_MESSAGES.connectionStateUnauthorized,
  "not-configured": UI_MESSAGES.connectionStateNotConfigured,
};

const CONNECTION_FAILURE_MESSAGES: Readonly<Record<ConnectionFailure, string>> = {
  "connection-invalid-url": UI_MESSAGES.connectionInvalidUrl,
  "connection-invalid-token": UI_MESSAGES.connectionInvalidToken,
  "connection-local-unsupported": UI_MESSAGES.connectionLocalUnsupported,
  "connection-io": UI_MESSAGES.connectionIo,
  "local-relay-failed": UI_MESSAGES.connectionLocalFailed,
};

const LOCAL_CONNECTION: ConnectionConfig = { mode: "local", url: "", token: "" };

const CONNECTION_MODE_ATTRIBUTE = "data-connection-mode";

const OUTSIDE_SETTINGS_FORM: readonly SettingsTabId[] = ["weather", "connection"];

const weatherOf = (place: PlaceCandidate): Settings["weather"] => ({ latitude: place.latitude, longitude: place.longitude, cityLabel: place.label });

export type PostalOutcome = { readonly search: PostalSearch; readonly save: Settings["weather"] | null };

export const settlePostal = (result: Result<readonly PlaceCandidate[], PostalFailure | RelayFailure>): PostalOutcome => {
  if (!result.ok) return { search: { phase: "failed", code: result.code }, save: null };
  const [first, ...others] = result.value;
  if (first === undefined) return { search: { phase: "failed", code: "postal-not-found" }, save: null };
  if (others.length > 0) return { search: { phase: "choose", candidates: result.value }, save: null };
  return { search: { phase: "idle" }, save: weatherOf(first) };
};

const postalStatusText = (postal: PostalSearch): string => {
  switch (postal.phase) {
    case "searching":
      return UI_MESSAGES.postalSearching;
    case "failed":
      return POSTAL_FAILURE_MESSAGES[postal.code];
    case "idle":
    case "choose":
      return "";
  }
};

const DOWNLOADING_PHASES: readonly TtsInstallPhase[] = ["downloading-runtime", "downloading-model"];
const STARTABLE_PHASES: readonly TtsInstallPhase[] = ["absent", "failed"];
const REMOVABLE_PHASES: readonly TtsInstallPhase[] = ["ready", "failed"];

const FRAMING_LABELS: Readonly<Record<FramingPreference, string>> = { auto: "自動", waist: "腰上", chest: "胸上" };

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
  done.setAttribute("id", `schedule-done-${item.id}`);
  done.setAttribute("aria-label", item.title);
  done.addEventListener("change", () => actions.mutate({ op: "schedule.toggle", id: item.id }));
  const remove = button("delete", LABELS.remove);
  remove.setAttribute("aria-label", `${item.title}を${LABELS.remove}`);
  remove.addEventListener("click", () => actions.mutate({ op: "schedule.delete", id: item.id }));
  return make("li", { class: "schedule-row", "data-done": String(item.done) }, [
    make("label", { class: "schedule-when" }, [done, make("span", { class: "schedule-time" }, [item.time])]),
    make("label", { class: "schedule-text", for: done.id }, [
      make("span", { class: "schedule-title" }, [item.title]),
      ...(item.date === "" ? [] : [make("span", { class: "schedule-date" }, [item.date])]),
    ]),
    ...(item.category === "" ? [] : [make("span", { class: "schedule-category" }, [item.category])]),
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

const newsRow = (item: NewsItem, selected: NewsItem, actions: LocalPanelActions): HTMLElement => {
  const open = make(
    "button",
    { type: "button", name: "news-item", class: "news-item", "data-news-id": item.id, "aria-pressed": String(item.id === selected.id) },
    [make("span", { class: "news-tag" }, [item.tag]), make("span", { class: "news-title" }, [item.title])],
  );
  open.addEventListener("click", () => actions.selectNews(item.id));
  return make("li", {}, [open]);
};

const publishedText = (publishedAt: string): readonly string[] => {
  const date = new Date(publishedAt);
  return Number.isNaN(date.getTime()) ? [] : [date.toLocaleString("ja-JP")];
};

const newsDetail = (item: NewsItem, actions: LocalPanelActions, withBack: boolean): readonly HTMLElement[] => {
  const back = make("button", { type: "button", class: "split-back", [UI_ATTRIBUTE]: UI_MARKS.splitBack }, [UI_MESSAGES.splitBack]);
  back.addEventListener("click", () => actions.selectNews(null));
  const react = make("button", { type: "button", class: "news-react", [UI_ATTRIBUTE]: UI_MARKS.newsReact }, [UI_MESSAGES.newsReact]);
  react.addEventListener("click", () => actions.reactNews(item.id));
  const link = item.url;
  const openLink = make("button", { type: "button", class: "news-open-link", [UI_ATTRIBUTE]: UI_MARKS.newsOpenLink }, [UI_MESSAGES.newsOpenLink]);
  openLink.addEventListener("click", () => {
    if (link !== null) actions.openNewsLink(link);
  });
  const published = publishedText(item.publishedAt).map((text) => make("time", { class: "news-time", datetime: item.publishedAt }, [text]));
  const detail = make("article", { class: "news-detail", [UI_ATTRIBUTE]: UI_MARKS.newsDetail }, [
    make("h3", { class: "news-detail-title" }, [item.title]),
    make("span", { class: "news-tag" }, [item.tag]),
    ...published,
    ...(item.summary === null ? [] : [make("p", { class: "news-summary" }, [item.summary])]),
    ...(item.reactionText === null ? [] : [make("p", { class: "news-reaction-text" }, [item.reactionText])]),
  ]);
  const operations = [react, ...(link !== null && isHttpsUrl(link) ? [openLink] : [])];
  return [...(withBack ? [back] : []), detail, make("div", { class: "news-actions" }, operations)];
};

const splitPane = (mark: string, className: string, children: readonly Child[]): HTMLElement =>
  make("div", { class: className, [UI_ATTRIBUTE]: mark }, children);

const newsPanel = (view: LocalPanelView, actions: LocalPanelActions): readonly HTMLElement[] => {
  const news = view.store.news.toReversed();
  const selected = news.find((item) => item.id === view.selectedNewsId) ?? news[0];
  const list = splitPane(UI_MARKS.splitList, "split-list", [
    selected === undefined
      ? empty(UI_MESSAGES.newsEmpty)
      : make("ul", { class: "panel-list news-list" }, news.map((item) => newsRow(item, selected, actions))),
  ]);
  const detail = splitPane(
    UI_MARKS.splitDetail,
    "split-detail",
    selected === undefined ? [empty(UI_MESSAGES.splitEmpty)] : newsDetail(selected, actions, view.narrow),
  );
  const detailOnly = view.narrow && view.newsDetailOpen && selected !== undefined;
  const panes = view.narrow ? (detailOnly ? [detail] : [list]) : [list, detail];
  return [make("div", { class: "split", "data-detail": String(!view.narrow || detailOnly) }, panes)];
};

const mcpSection = (info: McpInfo, actions: LocalPanelActions, enabled: HTMLInputElement, port: HTMLInputElement): readonly HTMLElement[] => {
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

  return [
    make("label", { class: "field-inline" }, [enabled, LABELS.mcpEnabled]),
    labeled(LABELS.mcpPort, port),
    make("p", { class: "mcp-row" }, [make("span", {}, [LABELS.mcpUrl]), state, url]),
    make("p", { class: "mcp-row" }, [make("span", {}, [LABELS.mcpToken]), token]),
    make("div", { class: "mcp-actions" }, [reveal, copy, regenerate]),
  ];
};

const pathInput = (mark: string, value: string, limit: number): HTMLInputElement =>
  make("input", { type: "text", name: mark, [UI_ATTRIBUTE]: mark, maxlength: String(limit), autocomplete: "off", value });

const INSTALLED_FIELDS: readonly (readonly [string, keyof TtsInstalledPaths])[] = [
  [UI_MARKS.irodoriBinaryPath, "executable"],
  [UI_MARKS.irodoriModelPath, "modelPath"],
];

const hintedField = (label: string, control: HTMLElement, hint: string, extra: readonly HTMLElement[] = []): HTMLLabelElement =>
  make("label", { class: "field" }, [make("span", {}, [label]), control, make("small", { class: "field-hint" }, [hint]), ...extra]);

const installedLine = (): HTMLElement => make("small", { class: "field-hint field-installed" });

const showInstalledPath = (input: HTMLInputElement, line: HTMLElement, path: string | null): void => {
  line.toggleAttribute("hidden", path === null);
  line.replaceChildren(...(path === null ? [] : [LABELS.installedPrefix, make("code", {}, [path])]));
  if (path === null) {
    input.removeAttribute("placeholder");
    return;
  }
  input.setAttribute("placeholder", path);
};

const syncInstalledPaths = (frame: ParentNode, paths: TtsInstalledPaths | null): void => {
  for (const [mark, key] of INSTALLED_FIELDS) {
    const input = frame.querySelector<HTMLInputElement>(`[${UI_ATTRIBUTE}="${mark}"]`);
    const line = input?.closest("label")?.querySelector<HTMLElement>(".field-installed") ?? null;
    if (input === null || line === null) continue;
    showInstalledPath(input, line, paths === null ? null : paths[key]);
  }
};

const placeSection = (current: Settings, postal: PostalSearch, actions: LocalPanelActions): HTMLFormElement => {
  const selected = prefectureOf(current.weather);

  const prefectureSelect = make("select", { [UI_ATTRIBUTE]: UI_MARKS.prefectureSelect }, [
    make("option", selected === null ? { value: "", selected: "" } : { value: "" }, [UI_MESSAGES.prefectureNone]),
    ...PREFECTURES.map((prefecture) =>
      make("option", prefecture.code === selected?.code ? { value: prefecture.code, selected: "" } : { value: prefecture.code }, [prefecture.name]),
    ),
  ]);
  prefectureSelect.addEventListener("change", () => {
    const picked = PREFECTURES.find((prefecture) => prefecture.code === prefectureSelect.value);
    if (picked === undefined) return;
    actions.savePlace({ latitude: picked.latitude, longitude: picked.longitude, cityLabel: picked.name });
  });

  const postalInput = make("input", {
    type: "text",
    name: UI_MARKS.postalInput,
    [UI_ATTRIBUTE]: UI_MARKS.postalInput,
    inputmode: "numeric",
    maxlength: String(FIELD_CHAR_LIMITS.postal),
    autocomplete: "off",
  });
  const search = make("button", { type: "submit", [UI_ATTRIBUTE]: UI_MARKS.postalSearch }, [LABELS.postalSearch]);
  search.toggleAttribute("disabled", postal.phase === "searching");
  const status = make("p", { class: "postal-status", role: "status", [UI_ATTRIBUTE]: UI_MARKS.postalStatus }, [postalStatusText(postal)]);
  const candidateButton = (place: PlaceCandidate): HTMLButtonElement => {
    const choose = make("button", { type: "button" }, [`${place.prefecture}${place.label}`]);
    choose.addEventListener("click", () => actions.savePlace(weatherOf(place)));
    return choose;
  };
  const candidates = make(
    "div",
    { class: "postal-candidates", role: "group", "aria-label": LABELS.candidates, [UI_ATTRIBUTE]: UI_MARKS.postalCandidates },
    postal.phase === "choose" ? postal.candidates.map(candidateButton) : [],
  );

  const form = make("form", { class: "panel-form place-form", [UI_ATTRIBUTE]: PLACE_FORM_MARK }, [
    make("p", { class: "place-current" }, [
      make("span", {}, [LABELS.currentPlace]),
      make("strong", { [UI_ATTRIBUTE]: UI_MARKS.placeCurrent }, [current.weather.cityLabel]),
    ]),
    labeled(LABELS.prefecture, prefectureSelect),
    make("div", { class: "postal-row" }, [labeled(LABELS.postal, postalInput), search]),
    status,
    candidates,
    make("p", { class: "postal-credit", [UI_ATTRIBUTE]: UI_MARKS.postalCredit }, [POSTAL.credit]),
  ]);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    actions.lookupPostal(postalInput.value);
  });

  return form;
};

const megabytes = (bytes: number): string => (bytes / BYTES_PER_MEGABYTE).toFixed(1);

const percentOf = (status: TtsInstallStatus): number | null =>
  status.totalBytes === 0 ? null : Math.min(100, Math.floor((status.receivedBytes / status.totalBytes) * 100));

const installDetail = (status: TtsInstallStatus): string => {
  if (status.phase === "unsupported") return UI_MESSAGES.ttsUnsupported;
  if (status.phase !== "failed" || status.failure === null) return "";
  return TTS_FAILURE_MESSAGES[status.failure];
};

const installStatusLine = (status: TtsInstallStatus): HTMLElement => {
  const detail = installDetail(status);
  return make("p", { class: "tts-install-status", role: "status", [UI_ATTRIBUTE]: UI_MARKS.ttsInstallStatus }, [
    make("span", { class: "tts-install-phase" }, [TTS_PHASE_MESSAGES[status.phase]]),
    ...(detail === "" ? [] : [make("span", { class: "tts-install-detail" }, [detail])]),
  ]);
};

const installProgress = (status: TtsInstallStatus): HTMLElement => {
  const percent = percentOf(status);
  const amount = `${megabytes(status.receivedBytes)} / ${megabytes(status.totalBytes)} MB`;
  return make("div", { class: "tts-install-progress", [UI_ATTRIBUTE]: UI_MARKS.ttsInstallProgress }, [
    make("progress", percent === null ? { max: "100" } : { max: "100", value: String(percent) }),
    make("span", {}, [percent === null ? amount : `${percent}% ${amount}`]),
  ]);
};

const installStart = (consent: boolean, actions: TtsInstallActions): { readonly consent: HTMLElement; readonly start: HTMLButtonElement } => {
  const box = make("input", { type: "checkbox", [UI_ATTRIBUTE]: UI_MARKS.ttsConsent });
  box.toggleAttribute("checked", consent);
  const start = make("button", { type: "button", [UI_ATTRIBUTE]: UI_MARKS.ttsInstallStart }, [UI_MESSAGES.ttsDownload]);
  start.toggleAttribute("disabled", !consent);
  box.addEventListener("change", () => {
    actions.setTtsConsent(box.checked);
    start.toggleAttribute("disabled", !box.checked);
  });
  start.addEventListener("click", () => actions.ttsInstallStart());
  return { consent: make("label", { class: "field-inline" }, [box, UI_MESSAGES.ttsConsent]), start };
};

const installCancel = (actions: TtsInstallActions): HTMLButtonElement => {
  const cancel = make("button", { type: "button", [UI_ATTRIBUTE]: UI_MARKS.ttsInstallCancel }, [UI_MESSAGES.ttsCancel]);
  cancel.addEventListener("click", () => actions.ttsInstallCancel());
  return cancel;
};

const installRemove = (actions: TtsInstallActions): HTMLButtonElement => {
  const remove = make("button", { type: "button", [UI_ATTRIBUTE]: UI_MARKS.ttsInstallRemove }, [UI_MESSAGES.ttsRemove]);
  const arm = (armed: boolean): void => {
    remove.setAttribute("data-armed", String(armed));
    remove.replaceChildren(document.createTextNode(armed ? UI_MESSAGES.ttsRemoveConfirm : UI_MESSAGES.ttsRemove));
  };
  remove.addEventListener("click", () => {
    if (remove.getAttribute("data-armed") !== "true") {
      arm(true);
      return;
    }
    arm(false);
    actions.ttsInstallRemove();
  });
  remove.addEventListener("blur", () => arm(false));
  return remove;
};

const installContent = (status: TtsInstallStatus, consent: boolean, actions: TtsInstallActions): readonly HTMLElement[] => {
  const downloading = DOWNLOADING_PHASES.includes(status.phase);
  const startable = STARTABLE_PHASES.includes(status.phase) ? installStart(consent, actions) : null;
  const operations = [
    ...(startable === null ? [] : [startable.start]),
    ...(downloading ? [installCancel(actions)] : []),
    ...(REMOVABLE_PHASES.includes(status.phase) ? [installRemove(actions)] : []),
  ];
  return [
    make("h3", { class: "tts-install-title" }, [LABELS.ttsInstallTitle]),
    installStatusLine(status),
    ...(downloading ? [installProgress(status)] : []),
    ...(startable === null ? [] : [startable.consent]),
    ...(operations.length === 0 ? [] : [make("div", { class: "tts-install-actions" }, operations)]),
    make("p", { class: "tts-ethics", [UI_ATTRIBUTE]: UI_MARKS.ttsEthics }, [
      make("span", {}, [UI_MESSAGES.ttsEthics]),
      make("span", {}, [UI_MESSAGES.ttsLicense]),
    ]),
  ];
};

const installSection = (view: LocalPanelView, actions: TtsInstallActions): HTMLElement =>
  make("section", { class: "tts-install", [UI_ATTRIBUTE]: TTS_INSTALL_MARK }, installContent(view.ttsInstall, view.ttsConsent, actions));

export const refreshTtsInstall = (frame: HTMLElement, status: TtsInstallStatus, consent: boolean, actions: TtsInstallActions): void => {
  frame.querySelector(`[${UI_ATTRIBUTE}="${TTS_INSTALL_MARK}"]`)?.replaceChildren(...installContent(status, consent, actions));
  syncInstalledPaths(frame, status.installedPaths);
};

type ModelChoice = { readonly ref: ModelRef; readonly text: string; readonly disabled: boolean };

const modelKey = (ref: ModelRef): string => `${ref.source}:${ref.id}`;

const entryChoice = (entry: ModelEntry): ModelChoice => {
  const origin = entry.ref.source === "user" ? UI_MESSAGES.modelUserSuffix : "";
  const problem = entry.problem === null ? "" : `（${MODEL_PROBLEM_MESSAGES[entry.problem]}）`;
  return { ref: entry.ref, text: `${entry.displayName}${origin}${problem}`, disabled: entry.state === "invalid" };
};

const modelChoices = (catalog: ModelCatalog | null, selected: ModelRef): readonly ModelChoice[] => {
  if (catalog === null) return [{ ref: DEFAULT_MODEL, text: DEFAULT_MODEL.id, disabled: false }];
  const listed = catalog.entries.map(entryChoice);
  const present = catalog.entries.some((entry) => modelKey(entry.ref) === modelKey(selected));
  return present ? listed : [{ ref: selected, text: `${UI_MESSAGES.modelMissing}${selected.id}`, disabled: true }, ...listed];
};

const modelStatusText = (active: ActiveModel | null): string => {
  if (active === null) return "";
  return active.problem === null
    ? `${UI_MESSAGES.modelShowing}${active.entry.displayName}`
    : `${UI_MESSAGES.modelFallbackStatus}${MODEL_PROBLEM_MESSAGES[active.problem]}`;
};

const modelSection = (
  models: LocalPanelView["models"],
  saved: ModelRef,
  canOpenFolder: boolean,
  actions: LocalPanelActions,
): readonly HTMLElement[] => {
  const selectedKey = modelKey(models.catalog === null ? DEFAULT_MODEL : saved);
  const choices = modelChoices(models.catalog, saved);
  const options = choices.map((choice) => {
    const option = make("option", { value: modelKey(choice.ref) }, [choice.text]);
    option.toggleAttribute("disabled", choice.disabled);
    option.toggleAttribute("selected", modelKey(choice.ref) === selectedKey);
    return option;
  });
  const select = make("select", { [UI_ATTRIBUTE]: UI_MARKS.modelSelect }, options);
  select.addEventListener("change", () => {
    const picked = choices.find((choice) => modelKey(choice.ref) === select.value);
    if (picked === undefined) return;
    actions.selectModel(picked.ref);
  });

  const status = make("p", { class: "field-hint model-status", role: "status", [UI_ATTRIBUTE]: UI_MARKS.modelStatus }, [modelStatusText(models.active)]);
  const folder = make("p", { class: "field-hint model-folder", [UI_ATTRIBUTE]: UI_MARKS.modelFolder }, [
    UI_MESSAGES.modelFolderGuide,
    ...(models.catalog === null ? [] : [make("code", {}, [models.catalog.userDir])]),
  ]);
  const reload = make("button", { type: "button", [UI_ATTRIBUTE]: UI_MARKS.modelReload }, [UI_MESSAGES.modelReload]);
  reload.toggleAttribute("disabled", models.reloading);
  reload.addEventListener("click", () => actions.reloadModels());
  const openFolder = make("button", { type: "button", [UI_ATTRIBUTE]: UI_MARKS.modelFolderOpen }, [UI_MESSAGES.modelFolderOpen]);
  openFolder.addEventListener("click", () => actions.openModelFolder());

  return [labeled(UI_MESSAGES.modelLabel, select), status, folder, make("div", { class: "model-actions" }, [reload, ...(canOpenFolder ? [openFolder] : [])])];
};

const tabMark = (tab: SettingsTabId): string => `${UI_MARKS.settingsTabPrefix}${tab}`;
const tabpanelMark = (tab: SettingsTabId): string => `${UI_MARKS.settingsTabpanelPrefix}${tab}`;
const tabId = (tab: SettingsTabId): string => `settings-tab-${tab}`;
const tabpanelId = (tab: SettingsTabId): string => `settings-tabpanel-${tab}`;
const marked = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

const tabpanel = (tab: SettingsTabId, selected: SettingsTabId, children: readonly Child[]): HTMLElement => {
  const panel = make(
    "div",
    { class: "settings-tabpanel", role: "tabpanel", id: tabpanelId(tab), "aria-labelledby": tabId(tab), [UI_ATTRIBUTE]: tabpanelMark(tab) },
    children,
  );
  panel.toggleAttribute("hidden", tab !== selected);
  return panel;
};

const forEngine = <T extends HTMLElement>(engine: TtsEngineId, selected: TtsEngineId, element: T): T => {
  element.setAttribute(ENGINE_ATTRIBUTE, engine);
  element.toggleAttribute("hidden", engine !== selected);
  return element;
};

const rootOf = (element: Element): ParentNode => element.closest(marked(UI_MARKS.panel)) ?? element.ownerDocument;

const showSettingsTab = (frame: ParentNode, selected: SettingsTabId): void => {
  for (const tab of SETTINGS_TAB_IDS) {
    const button = frame.querySelector(marked(tabMark(tab)));
    button?.setAttribute("aria-selected", String(tab === selected));
    button?.setAttribute("tabindex", tab === selected ? "0" : "-1");
    frame.querySelector(marked(tabpanelMark(tab)))?.toggleAttribute("hidden", tab !== selected);
  }
  frame.querySelector('.settings-form button[name="save"]')?.toggleAttribute("hidden", OUTSIDE_SETTINGS_FORM.includes(selected));
};

const syncConnectionMode = (frame: ParentNode): void => {
  const mode = frame.querySelector<HTMLSelectElement>(marked(UI_MARKS.connectionMode))?.value ?? null;
  for (const element of frame.querySelectorAll(`[${CONNECTION_MODE_ATTRIBUTE}]`)) {
    element.toggleAttribute("hidden", element.getAttribute(CONNECTION_MODE_ATTRIBUTE) !== mode);
  }
};

const selectedSettingsTab = (frame: ParentNode): SettingsTabId | null => {
  const selected = frame.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute(UI_ATTRIBUTE) ?? null;
  return SETTINGS_TAB_IDS.find((tab) => tabMark(tab) === selected) ?? null;
};

export const syncSettingsPanel = (frame: ParentNode): void => {
  const selected = selectedSettingsTab(frame);
  if (selected !== null) showSettingsTab(frame, selected);
  syncConnectionMode(frame);
  const engine = frame.querySelector<HTMLSelectElement>(marked(UI_MARKS.ttsEngineSelect))?.value ?? null;
  for (const element of frame.querySelectorAll(`[${ENGINE_ATTRIBUTE}]`)) element.toggleAttribute("hidden", element.getAttribute(ENGINE_ATTRIBUTE) !== engine);
  const test = frame.querySelector<HTMLButtonElement>(marked(UI_MARKS.ttsTest));
  if (test === null) return;
  const enabled = frame.querySelector<HTMLInputElement>(`.settings-form input[name="${VOICE_ENABLED_FIELD}"]`)?.checked ?? false;
  test.toggleAttribute("disabled", !enabled || test.getAttribute("aria-busy") === "true");
};

const settingsTabs = (selected: SettingsTabId, choose: (tab: SettingsTabId, focus: boolean) => void): HTMLElement => {
  const buttons = SETTINGS_TAB_IDS.map((tab) => {
    const button = make(
      "button",
      {
        type: "button",
        role: "tab",
        id: tabId(tab),
        "aria-controls": tabpanelId(tab),
        "aria-selected": String(tab === selected),
        tabindex: tab === selected ? "0" : "-1",
        [UI_ATTRIBUTE]: tabMark(tab),
      },
      [TAB_LABELS[tab]],
    );
    button.addEventListener("click", () => choose(tab, false));
    return button;
  });
  const list = make("div", { class: "settings-tabs", role: "tablist", "aria-label": LABELS.settingsTabs, [UI_ATTRIBUTE]: UI_MARKS.settingsTabs }, buttons);
  list.addEventListener("keydown", (event) => {
    const step = TAB_KEYS[event.key];
    const index = buttons.findIndex((button) => button === event.target);
    if (step === undefined || index < 0) return;
    const next = SETTINGS_TAB_IDS.at(step(index, SETTINGS_TAB_IDS.length));
    if (next === undefined) return;
    event.preventDefault();
    choose(next, true);
  });
  return list;
};

const voiceTestText = (state: VoiceTestState): string => {
  switch (state.phase) {
    case "idle":
      return "";
    case "running":
      return UI_MESSAGES.ttsTestRunning;
    case "played":
      return `${UI_MESSAGES.ttsTestPlayed}${ENGINE_LABELS[state.engine]}`;
    case "unavailable":
      return UI_MESSAGES.ttsTestFailed;
    case "muted":
      return UI_MESSAGES.ttsTestMuted;
    case "save-failed":
      return UI_MESSAGES.ttsTestSaveFailed;
  }
};

const connectionStatusText = (connection: LocalPanelView["connection"]): string =>
  connection.error === null ? CONNECTION_STATE_MESSAGES[connection.state] : CONNECTION_FAILURE_MESSAGES[connection.error];

const forConnectionMode = <T extends HTMLElement>(mode: ConnectionMode, selected: ConnectionMode, element: T): T => {
  element.setAttribute(CONNECTION_MODE_ATTRIBUTE, mode);
  element.toggleAttribute("hidden", mode !== selected);
  return element;
};

const connectionForm = (connection: LocalPanelView["connection"], actions: LocalPanelActions): HTMLFormElement => {
  const modes = CONNECTION_MODES.filter((mode) => mode === "remote" || connection.localSupported);
  const saved = connection.config?.mode ?? "local";
  const selected = modes.find((mode) => mode === saved) ?? "remote";
  const mode = make(
    "select",
    { name: UI_MARKS.connectionMode, [UI_ATTRIBUTE]: UI_MARKS.connectionMode },
    modes.map((value) => make("option", value === selected ? { value, selected: "" } : { value }, [CONNECTION_MODE_LABELS[value]])),
  );
  const url = make("input", {
    type: "text",
    name: UI_MARKS.connectionUrl,
    [UI_ATTRIBUTE]: UI_MARKS.connectionUrl,
    inputmode: "url",
    autocomplete: "off",
    spellcheck: "false",
    value: connection.config?.url ?? "",
  });
  const token = make("input", { type: "password", name: UI_MARKS.connectionToken, [UI_ATTRIBUTE]: UI_MARKS.connectionToken, autocomplete: "off" });
  // value 属性に置くと、トークンが DOM の直列化（outerHTML）に残るため、属性でなく入力の値だけに入れる
  token.setRangeText(connection.config?.token ?? "");
  const save = make("button", { type: "submit", [UI_ATTRIBUTE]: UI_MARKS.connectionSave }, [UI_MESSAGES.connectionSave]);
  const status = make("p", { class: "field-hint connection-status", role: "status", [UI_ATTRIBUTE]: UI_MARKS.connectionStatus }, [connectionStatusText(connection)]);
  const form = make("form", { class: "panel-form connection-form", [UI_ATTRIBUTE]: UI_MARKS.connectionForm, novalidate: "" }, [
    status,
    labeled(LABELS.connectionMode, mode),
    forConnectionMode("remote", selected, labeled(UI_MESSAGES.connectionUrl, url)),
    forConnectionMode("remote", selected, labeled(UI_MESSAGES.connectionToken, token)),
    save,
  ]);
  mode.addEventListener("change", () => syncConnectionMode(form));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const picked = modes.find((value) => value === mode.value) ?? selected;
    actions.saveConnection(picked === "local" ? LOCAL_CONNECTION : { mode: picked, url: url.value.trim(), token: token.value.trim() });
  });
  return form;
};

const settingsPanel = (view: LocalPanelView, actions: LocalPanelActions): LocalPanelContent => {
  const current = view.store.settings;
  const voiceEnabled = checkbox(VOICE_ENABLED_FIELD, current.voice.enabled);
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
  const framing = make(
    "select",
    { name: "framing" },
    FRAMING_PREFERENCES.map((preference) =>
      make("option", preference === current.display.framing ? { value: preference, selected: "" } : { value: preference }, [FRAMING_LABELS[preference]]),
    ),
  );
  const engine = make(
    "select",
    { name: UI_MARKS.ttsEngineSelect, [UI_ATTRIBUTE]: UI_MARKS.ttsEngineSelect },
    TTS_ENGINE_IDS.map((id) => make("option", id === current.voice.engine ? { value: id, selected: "" } : { value: id }, [ENGINE_LABELS[id]])),
  );
  const irodoriVoice = pathInput(UI_MARKS.irodoriVoicePath, current.voice.irodori.voiceFilePath, FIELD_CHAR_LIMITS.voiceFilePath);
  const irodoriBinary = pathInput(UI_MARKS.irodoriBinaryPath, current.voice.irodori.binaryPath, FIELD_CHAR_LIMITS.binaryPath);
  const irodoriModel = pathInput(UI_MARKS.irodoriModelPath, current.voice.irodori.modelPath, FIELD_CHAR_LIMITS.modelPath);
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
  const botName = make("input", { type: "text", name: "orca-bot-name", maxlength: String(FIELD_CHAR_LIMITS.botName), autocomplete: "off", value: current.orca.botName });

  const collect = (): Settings => ({
    voice: {
      enabled: voiceEnabled.checked,
      volume: numberIn(volume.value, VOLUME_BOUNDS) ?? current.voice.volume,
      engine: TTS_ENGINE_IDS.find((id) => id === engine.value) ?? current.voice.engine,
      enginePath: enginePath.value.trim(),
      speakerStyleId: style.value.trim() === "" ? null : (numberIn(style.value, STYLE_BOUNDS) ?? current.voice.speakerStyleId),
      irodori: { binaryPath: irodoriBinary.value.trim(), modelPath: irodoriModel.value.trim(), voiceFilePath: irodoriVoice.value.trim() },
    },
    weather: current.weather,
    news: { feedUrls: feeds.map((input) => input.value.trim()).filter((url) => url !== "") },
    mcp: { enabled: mcpEnabled.checked, port: numberIn(mcpPort.value, PORT_BOUNDS) ?? current.mcp.port },
    orca: { appPath: orcaPath.value.trim(), botName: botName.value.trim() },
    display: {
      framing: FRAMING_PREFERENCES.find((preference) => preference === framing.value) ?? current.display.framing,
      model: current.display.model,
    },
  });

  const selected = view.settingsTab;
  const engineNow = current.voice.engine;
  const running = view.voiceTest.phase === "running";
  const testButton = make("button", { type: "button", [UI_ATTRIBUTE]: UI_MARKS.ttsTest, "aria-busy": String(running) }, [UI_MESSAGES.ttsTest]);
  testButton.toggleAttribute("disabled", running || !current.voice.enabled);
  testButton.addEventListener("click", () => {
    if (testButton.disabled) return;
    actions.testVoice(collect().voice);
  });
  const testStatus = make("p", { class: "field-hint tts-test-status", role: "status", [UI_ATTRIBUTE]: UI_MARKS.ttsTestStatus }, [voiceTestText(view.voiceTest)]);
  const sync = (element: Element): void => syncSettingsPanel(rootOf(element));
  voiceEnabled.addEventListener("change", () => sync(voiceEnabled));
  engine.addEventListener("change", () => sync(engine));

  const save = button("save", LABELS.save, "submit");
  save.toggleAttribute("hidden", OUTSIDE_SETTINGS_FORM.includes(selected));
  const form = make("form", { class: "panel-form settings-form", novalidate: "" }, [
    tabpanel("voice", selected, [
      make("label", { class: "field-inline" }, [voiceEnabled, LABELS.voiceEnabled]),
      labeled(LABELS.volume, volume),
      labeled(LABELS.ttsEngine, engine),
      make("div", { class: "tts-test" }, [testButton, testStatus]),
      forEngine("aivis", engineNow, labeled(LABELS.speakerStyle, style)),
      forEngine("aivis", engineNow, labeled(LABELS.enginePath, enginePath)),
      forEngine("irodori", engineNow, installSection(view, actions)),
      forEngine("irodori", engineNow, hintedField(LABELS.irodoriVoicePath, irodoriVoice, LABELS.irodoriVoiceHint)),
      forEngine("irodori", engineNow, hintedField(LABELS.irodoriBinaryPath, irodoriBinary, LABELS.irodoriBinaryHint, [installedLine()])),
      forEngine("irodori", engineNow, hintedField(LABELS.irodoriModelPath, irodoriModel, LABELS.irodoriModelHint, [installedLine()])),
    ]),
    tabpanel("display", selected, [labeled(LABELS.framing, framing), ...modelSection(view.models, current.display.model, view.canOpenModelsFolder, actions)]),
    tabpanel("news", selected, feeds),
    tabpanel("mcp", selected, mcpSection(view.mcp, actions, mcpEnabled, mcpPort)),
    tabpanel("orca", selected, [
      labeled(LABELS.orcaPath, orcaPath),
      make("label", { class: "field" }, [
        make("span", {}, [LABELS.botName]),
        botName,
        make("small", { class: "field-hint" }, [LABELS.botNameHint]),
      ]),
    ]),
    save,
  ]);
  syncInstalledPaths(form, view.ttsInstall.installedPaths);

  const choose = (tab: SettingsTabId, focus: boolean): void => {
    const root = rootOf(form);
    showSettingsTab(root, tab);
    root.querySelector(".panel-body")?.scrollTo(0, 0);
    if (focus) root.querySelector<HTMLElement>(marked(tabMark(tab)))?.focus();
    actions.selectSettingsTab(tab);
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    for (const input of feeds) input.setCustomValidity(feedProblem(input.value));
    const invalid = Array.from(form.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")).find((field) => !field.validity.valid);
    if (invalid !== undefined) {
      const owner = invalid.closest('[role="tabpanel"]')?.getAttribute(UI_ATTRIBUTE) ?? null;
      choose(SETTINGS_TAB_IDS.find((tab) => tabpanelMark(tab) === owner) ?? selectedSettingsTab(rootOf(form)) ?? selected, false);
      invalid.reportValidity();
      return;
    }
    actions.mutate({ op: "settings.update", settings: collect() });
  });
  const hideWindow = make("button", { type: "button", [UI_ATTRIBUTE]: UI_MARKS.windowHide }, [UI_MESSAGES.windowHide]);
  hideWindow.addEventListener("click", () => actions.hideWindow());
  return {
    heading: settingsTabs(selected, choose),
    body: [
      tabpanel("weather", selected, [placeSection(current, view.postal, actions)]),
      form,
      tabpanel("connection", selected, [connectionForm(view.connection, actions)]),
      hideWindow,
    ],
  };
};

const bodyOnly = (body: readonly HTMLElement[]): LocalPanelContent => ({ heading: null, body });

export const renderLocalPanel = (panel: PanelId, view: LocalPanelView, actions: LocalPanelActions): LocalPanelContent => {
  switch (panel) {
    case "schedule":
      return bodyOnly(schedulePanel(view, actions));
    case "news":
      return bodyOnly(newsPanel(view, actions));
    case "settings":
      return settingsPanel(view, actions);
    case "todo":
      return bodyOnly(todoPanel({ todos: view.store.todos, link: view.link }, actions));
    case "tasks":
    case "notices":
    case "chat":
      return bodyOnly([]);
  }
};
