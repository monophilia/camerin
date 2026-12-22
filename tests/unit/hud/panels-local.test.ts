import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_MODEL,
  DEFAULT_SETTINGS,
  EMPTY_STORE,
  FIELD_CHAR_LIMITS,
  IRODORI_MODEL,
  MODEL_PROBLEM_MESSAGES,
  NEWS_FEED,
  PANEL_IDS,
  POSTAL,
  SETTINGS_TAB_IDS,
  STORE_LIMITS,
  TTS_FAILURE_MESSAGES,
  TTS_PHASE_MESSAGES,
  UI_ATTRIBUTE,
  UI_MARKS,
  UI_MESSAGES,
} from "../../../src/contract/types";
import type {
  ActiveModel,
  ConnectionConfig,
  ConnectionFailure,
  McpInfo,
  ModelCatalog,
  ModelEntry,
  ModelRef,
  NewsItem,
  OrcaSendTodoRequest,
  PanelId,
  PlaceCandidate,
  RawFeed,
  RelayConnectionState,
  ScheduleItem,
  Settings,
  SettingsTabId,
  SpeechTrigger,
  StoreData,
  StoreMutation,
  TodoItem,
  TtsInstallStatus,
} from "../../../src/contract/types";
import { refreshTtsInstall, renderLocalPanel, settlePostal, syncSettingsPanel } from "../../../src/renderer/hud/panels-local";
import type { LocalPanelActions, LocalPanelView, PostalSearch } from "../../../src/renderer/hud/panels-local";
import { parseFeed } from "../../../src/renderer/hud/rss";
import { isStoreMutation } from "../../../src/shared/guards/ipc";

const FEED_URL = "https://example.com/feed.xml";
const PUB_DATE = "Mon, 14 Dec 2026 03:00:00 GMT";
const PUB_ISO = "2026-12-14T03:00:00.000Z";

const rssFeed = (items: string, title = "サンプル"): RawFeed => ({
  url: FEED_URL,
  xml: `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${title}</title>${items}</channel></rss>`,
});

const rssItem = (title: string, link: string, pubDate = PUB_DATE): string =>
  `<item><title>${title}</title><link>${link}</link><pubDate>${pubDate}</pubDate></item>`;

const atomFeed = (entries: string): RawFeed => ({
  url: FEED_URL,
  xml: `<feed xmlns="http://www.w3.org/2005/Atom"><title>アトム</title>${entries}</feed>`,
});

describe("parseFeed", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("RSS 2.0 の item から題・リンク・日時を取る", () => {
    const rss = rssFeed(rssItem("記事A", "https://example.com/a"));
    expect(parseFeed(rss)).toEqual([
      { title: "記事A", url: "https://example.com/a", publishedAt: PUB_ISO, tag: "サンプル" },
    ]);
  });

  it("Atom の entry から題・リンク・日時を取る", () => {
    const atom = atomFeed(
      '<entry><title>記事B</title><link rel="alternate" href="https://example.com/b"/><updated>2026-12-14T03:00:00Z</updated></entry>',
    );
    expect(parseFeed(atom).map((n) => n.url)).toEqual(["https://example.com/b"]);
    expect(parseFeed(atom)).toEqual([
      { title: "記事B", url: "https://example.com/b", publishedAt: PUB_ISO, tag: "アトム" },
    ]);
  });

  it("壊れた XML と、item の無い XML は 0 件", () => {
    const broken: RawFeed = {
      url: FEED_URL,
      xml: "<rss><channel><item><title>x</title><link>https://example.com/x</link></channel>",
    };
    const empty = rssFeed("");
    expect([parseFeed(broken), parseFeed(empty)]).toEqual([[], []]);
  });

  it("リンクが javascript: の項目は捨て、1 つの feed は maxItemsPerFeed 件まで", () => {
    const withScript = rssFeed(rssItem("罠", "javascript:alert(1)"));
    const many = rssFeed(
      Array.from({ length: NEWS_FEED.maxItemsPerFeed + 5 }, (_, i) => rssItem(`記事${i}`, `https://example.com/${i}`)).join(""),
    );
    expect([parseFeed(withScript).length, parseFeed(many).length]).toEqual([0, NEWS_FEED.maxItemsPerFeed]);
  });

  it("http のリンクは残り、url が上限を超える項目は捨てる", () => {
    const tooLong = `https://example.com/${"a".repeat(FIELD_CHAR_LIMITS.url)}`;
    const feed = rssFeed(rssItem("平文", "http://example.com/plain") + rssItem("長い", tooLong));
    expect(parseFeed(feed).map((n) => n.url)).toEqual(["http://example.com/plain"]);
  });

  it("日時が直せない項目は、解析した時刻になる", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T00:00:00.000Z"));
    const feed = rssFeed(rssItem("日時なし", "https://example.com/n", "いつか"));
    expect(parseFeed(feed).map((n) => n.publishedAt)).toEqual(["2026-12-15T00:00:00.000Z"]);
  });

  it("121 文字の題は 120 文字に、41 文字の feed の題は 40 文字に切られ、結果は news.ingest-rss の型ガードを通る", () => {
    const items = parseFeed(
      rssFeed(rssItem("あ".repeat(FIELD_CHAR_LIMITS.title + 1), "https://example.com/t"), "い".repeat(FIELD_CHAR_LIMITS.tag + 1)),
    );
    expect([items[0]?.title.length, items[0]?.tag.length, isStoreMutation({ op: "news.ingest-rss", items })]).toEqual([
      FIELD_CHAR_LIMITS.title,
      FIELD_CHAR_LIMITS.tag,
      true,
    ]);
  });

  it("題の 120 番目と 121 番目の符号単位が 1 つの絵文字の時、絵文字を割らずに 119 で切り、結果は news.ingest-rss の型ガードを通る", () => {
    const title = `${"あ".repeat(FIELD_CHAR_LIMITS.title - 1)}😀い`;
    const items = parseFeed(rssFeed(rssItem(title, "https://example.com/s")));
    expect([items[0]?.title.length, isStoreMutation({ op: "news.ingest-rss", items })]).toEqual([
      FIELD_CHAR_LIMITS.title - 1,
      true,
    ]);
  });
});

const NOW = new Date(2026, 11, 15, 9, 5);
const TODAY = "2026-12-15";
const TOKEN = "tok-3f9a1c7e5b2d4086";

const MCP_INFO: McpInfo = { state: "listening", url: "http://127.0.0.1:47821/mcp", token: TOKEN };

const scheduleItem = (id: string, title: string): ScheduleItem => ({
  id,
  date: TODAY,
  time: "10:00",
  title,
  category: "仕事",
  done: false,
});

const newsItem = (id: string, title: string): NewsItem => ({
  id,
  source: "rss",
  title,
  summary: null,
  url: `https://example.com/${id}`,
  tag: "サンプル",
  publishedAt: PUB_ISO,
  reactionText: null,
});

const todoItem = (id: string, title: string): TodoItem => ({ id, title, memo: "", done: false, createdAt: PUB_ISO, sentAt: null });

const storeWith = (patch: Partial<StoreData>): StoreData => ({ ...EMPTY_STORE, ...patch });

const ABSENT: TtsInstallStatus = { phase: "absent", receivedBytes: 0, totalBytes: 0, failure: null, installedPaths: null };

const LOCAL_CONNECTION: LocalPanelView["connection"] = {
  config: { mode: "local", url: "", token: "" },
  state: "open",
  localSupported: true,
  error: null,
};

const installStatus = (patch: Partial<TtsInstallStatus>): TtsInstallStatus => ({ ...ABSENT, ...patch });

const mount = (panel: PanelId, patch: Partial<LocalPanelView> = {}, override: Partial<LocalPanelActions> = {}) => {
  const mutations: StoreMutation[] = [];
  const speeches: SpeechTrigger[] = [];
  const copied: string[] = [];
  const sentTodos: OrcaSendTodoRequest[] = [];
  const lookups: string[] = [];
  const places: StoreData["settings"]["weather"][] = [];
  const hideWindow = vi.fn();
  const ttsInstallStart = vi.fn();
  const ttsInstallCancel = vi.fn();
  const ttsInstallRemove = vi.fn();
  const setTtsConsent = vi.fn();
  const selectModel = vi.fn();
  const reloadModels = vi.fn();
  const openModelFolder = vi.fn();
  const selectNews = vi.fn<(id: string | null) => void>();
  const reactNews = vi.fn<(id: string) => void>();
  const openNewsLink = vi.fn<(url: string) => void>();
  const selectSettingsTab = vi.fn<(tab: SettingsTabId) => void>();
  const testVoice = vi.fn<(voice: Settings["voice"]) => void>();
  const saveConnection = vi.fn<(config: ConnectionConfig) => void>();
  const actions: LocalPanelActions = {
    mutate: (mutation) => {
      mutations.push(mutation);
    },
    sendTodo: async (request) => {
      sentTodos.push(request);
      return true;
    },
    requestSpeech: (trigger) => {
      speeches.push(trigger);
    },
    regenerateToken: async () => MCP_INFO,
    copyText: (text) => {
      copied.push(text);
    },
    hideWindow,
    lookupPostal: (input) => {
      lookups.push(input);
    },
    savePlace: (weather) => {
      places.push(weather);
    },
    ttsInstallStart,
    ttsInstallCancel,
    ttsInstallRemove,
    setTtsConsent,
    selectModel,
    reloadModels,
    openModelFolder,
    selectNews,
    reactNews,
    openNewsLink,
    selectSettingsTab,
    testVoice,
    saveConnection,
    ...override,
  };
  const view: LocalPanelView = {
    store: EMPTY_STORE,
    now: NOW,
    mcp: MCP_INFO,
    link: "connected",
    ttsInstall: ABSENT,
    ttsConsent: false,
    postal: { phase: "idle" },
    models: { catalog: null, active: null, reloading: false },
    canOpenModelsFolder: true,
    canHideWindow: true,
    layout: "split",
    selectedNewsId: null,
    newsDetailOpen: false,
    settingsTab: "weather",
    voiceTest: { phase: "idle" },
    connection: LOCAL_CONNECTION,
    ...patch,
  };
  const host = document.createElement("div");
  const { heading, body } = renderLocalPanel(panel, view, actions);
  host.append(...(heading === null ? [] : [heading]), ...body);
  document.body.replaceChildren(host);
  return {
    heading,
    selectSettingsTab,
    testVoice,
    saveConnection,
    host,
    actions,
    mutations,
    speeches,
    copied,
    sentTodos,
    lookups,
    places,
    hideWindow,
    ttsInstallStart,
    ttsInstallCancel,
    ttsInstallRemove,
    setTtsConsent,
    selectModel,
    reloadModels,
    openModelFolder,
    selectNews,
    reactNews,
    openNewsLink,
  };
};

const mark = <T extends HTMLElement = HTMLElement>(host: ParentNode, name: string): T | null =>
  host.querySelector<T>(`[${UI_ATTRIBUTE}="${name}"]`);

const textOf = (host: ParentNode, name: string): string | null => mark(host, name)?.textContent ?? null;

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const control = (host: ParentNode, name: string): HTMLInputElement | null => host.querySelector<HTMLInputElement>(`[name="${name}"]`);

const controls = (host: ParentNode, name: string): readonly HTMLInputElement[] =>
  Array.from(host.querySelectorAll<HTMLInputElement>(`[name="${name}"]`));

const fill = (element: HTMLInputElement | HTMLSelectElement | null, value: string): void => {
  if (element === null) return;
  element.value = value;
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
};

const toggle = (element: HTMLInputElement | null, checked: boolean): void => {
  if (element === null || element.checked === checked) return;
  element.click();
};

const settingsUpdates = (mutations: readonly StoreMutation[]) =>
  mutations.flatMap((mutation) => (mutation.op === "settings.update" ? [mutation.settings] : []));

const tabOf = (host: ParentNode, tab: SettingsTabId): HTMLElement | null => mark(host, `${UI_MARKS.settingsTabPrefix}${tab}`);

const tabpanelOf = (host: ParentNode, tab: SettingsTabId): HTMLElement | null => mark(host, `${UI_MARKS.settingsTabpanelPrefix}${tab}`);

const isHidden = (element: Element | null | undefined): boolean | null => (element === null || element === undefined ? null : element.hasAttribute("hidden"));

const shownTabpanels = (host: ParentNode): readonly (string | null)[] =>
  Array.from(host.querySelectorAll('[role="tabpanel"]:not([hidden])'), (panel) => panel.getAttribute(UI_ATTRIBUTE));

describe("予定のパネル", () => {
  it("追加すると schedule.add が、チェックで schedule.toggle が渡る", () => {
    const { host, mutations } = mount("schedule", { store: storeWith({ schedule: [scheduleItem("s1", "歯医者")] }) });
    fill(control(host, "title"), "買い物");
    control(host, "add")?.click();
    control(host, "done")?.click();
    expect(mutations.map((m) => m.op)).toEqual(["schedule.add", "schedule.toggle"]);
    expect(mutations).toEqual([
      expect.objectContaining({ op: "schedule.add", date: TODAY, title: "買い物" }),
      { op: "schedule.toggle", id: "s1" },
    ]);
    control(host, "delete")?.click();
    expect(mutations.at(-1)).toEqual({ op: "schedule.delete", id: "s1" });
  });

  it("th-schedule-title-toggle: 予定の題を押すと、その予定のチェックが切り替わり schedule.toggle が渡る。削除のボタンは題を押せる範囲の外に在る", () => {
    const store = storeWith({ schedule: [scheduleItem("s1", "歯医者"), { ...scheduleItem("s2", "買い物"), time: "11:00" }] });
    const { host, mutations } = mount("schedule", { store });
    const titles = Array.from(host.querySelectorAll<HTMLElement>(".schedule-title"));
    const second = titles.find((title) => title.textContent === "買い物");
    second?.click();
    const checks = controls(host, "done");
    const labels = Array.from(host.querySelectorAll<HTMLLabelElement>("label"));
    expect({
      mutations,
      checked: checks.map((check) => check.checked),
      uniqueIds: new Set(checks.map((check) => check.id)).size === checks.length && checks.every((check) => check.id !== ""),
      deleteInsideLabel: controls(host, "delete").some((remove) => labels.some((label) => label.contains(remove))),
    }).toEqual({
      mutations: [{ op: "schedule.toggle", id: "s2" }],
      checked: [false, true],
      uniqueIds: true,
      deleteInsideLabel: false,
    });
  });

  it("題が空のままでは追加の変更を渡さない", () => {
    const { host, mutations } = mount("schedule");
    control(host, "add")?.click();
    expect(mutations).toEqual([]);
  });

  it("入力欄の文字数の上限は FIELD_CHAR_LIMITS の値", () => {
    const { host } = mount("schedule");
    expect([control(host, "title")?.maxLength, control(host, "category")?.maxLength]).toEqual([
      FIELD_CHAR_LIMITS.title,
      FIELD_CHAR_LIMITS.category,
    ]);
  });
});

describe("ニュースのパネル", () => {
  it("th-split-news: 一覧は新しい順、詳細は題・タグ・日時・要約・反応の文（null は出さない）、https の時だけ元の記事を開くボタン、ボタンは reactNews・openNewsLink を呼ぶ", () => {
    const full: NewsItem = { ...newsItem("n2", "記事B"), summary: "要約B", reactionText: "反応B" };
    const bare: NewsItem = { ...newsItem("n1", "記事A"), url: "http://example.com/n1" };
    const { host, reactNews, openNewsLink } = mount("news", { store: storeWith({ news: [bare, full] }), selectedNewsId: "n2" });
    const rows = Array.from(host.querySelectorAll<HTMLElement>("button.news-item"));
    const detail = mark(host, UI_MARKS.newsDetail);
    mark(host, UI_MARKS.newsReact)?.click();
    mark(host, UI_MARKS.newsOpenLink)?.click();
    expect({
      ids: rows.map((row) => row.getAttribute("data-news-id")),
      pressed: rows.map((row) => row.getAttribute("aria-pressed")),
      detail: ["記事B", "サンプル", "要約B", "反応B"].map((part) => detail?.textContent?.includes(part)),
      react: reactNews.mock.calls,
      open: openNewsLink.mock.calls,
    }).toEqual({
      ids: ["n2", "n1"],
      pressed: ["true", "false"],
      detail: [true, true, true, true],
      react: [["n2"]],
      open: [["https://example.com/n2"]],
    });
    const second = mount("news", { store: storeWith({ news: [bare, full] }), selectedNewsId: "n1" });
    expect(mark(second.host, UI_MARKS.newsOpenLink)).toBe(null);
  });

  it("th-split-news: 選んでいない時は先頭を選び、行を押すと selectNews(id) を呼ぶ", () => {
    const { host, selectNews } = mount("news", { store: storeWith({ news: [newsItem("n1", "記事A"), newsItem("n2", "記事B")] }) });
    const rows = Array.from(host.querySelectorAll<HTMLElement>("button.news-item"));
    rows[1]?.click();
    expect({ pressed: rows.map((row) => row.getAttribute("aria-pressed")), calls: selectNews.mock.calls }).toEqual({
      pressed: ["true", "false"],
      calls: [["n1"]],
    });
  });

  it("th-split-news-narrow: 狭い幅では一覧だけを出し、詳細を開くと news-detail と split-back に替わり、split-back で selectNews(null) を呼ぶ", () => {
    const store = storeWith({ news: [newsItem("n1", "記事A")] });
    const list = mount("news", { store, layout: "sheet" });
    const listing = [mark(list.host, UI_MARKS.newsDetail), mark(list.host, UI_MARKS.splitBack), list.host.querySelectorAll("button.news-item").length];
    const opened = mount("news", { store, layout: "sheet", selectedNewsId: "n1", newsDetailOpen: true });
    const openedMarks = [
      mark(opened.host, UI_MARKS.newsDetail) === null,
      mark(opened.host, UI_MARKS.splitBack) === null,
      opened.host.querySelectorAll("button.news-item").length,
    ];
    mark(opened.host, UI_MARKS.splitBack)?.click();
    expect({ listing, openedMarks, back: opened.selectNews.mock.calls }).toEqual({
      listing: [null, null, 1],
      openedMarks: [false, false, 0],
      back: [[null]],
    });
  });

  it("th-news-layouts: split は一覧と news-detail を並べ、stacked は newsDetailOpen=false で一覧だけ、true で split-back と news-detail だけ。.split の data-layout は layout と同じ", () => {
    const store = storeWith({ news: [newsItem("n1", "記事A")] });
    const count = (host: ParentNode, selector: string): number => host.querySelectorAll(selector).length;
    const parts = (host: ParentNode): readonly number[] => [
      count(host, "button.news-item"),
      count(host, `[${UI_ATTRIBUTE}="${UI_MARKS.newsDetail}"]`),
      count(host, `[${UI_ATTRIBUTE}="${UI_MARKS.splitBack}"]`),
    ];
    const split = mount("news", { store, layout: "split" });
    const closed = mount("news", { store, layout: "stacked", newsDetailOpen: false });
    const open = mount("news", { store, layout: "stacked", selectedNewsId: "n1", newsDetailOpen: true });
    const sheet = mount("news", { store, layout: "sheet" });
    expect({
      split: parts(split.host),
      closed: parts(closed.host),
      open: parts(open.host),
      layouts: [split, closed, open, sheet].map((entry) => entry.host.querySelector(".split")?.getAttribute("data-layout")),
    }).toEqual({
      split: [1, 1, 0],
      closed: [1, 0, 0],
      open: [0, 1, 1],
      layouts: ["split", "stacked", "stacked", "sheet"],
    });
  });

  it("th-split-news: 詳細の日時は端末の時刻で 年/月/日 時:分 にし、月・日・時は 2 桁、秒は出さない", () => {
    const publishedAt = new Date(2026, 0, 5, 9, 7, 30).toISOString();
    const { host } = mount("news", { store: storeWith({ news: [{ ...newsItem("n1", "記事A"), publishedAt }] }) });
    expect(mark(host, UI_MARKS.newsDetail)?.querySelector("time")?.textContent).toBe("2026/01/05 09:07");
  });

  it("ニュースが無い時は、無い旨の文言を出す", () => {
    const { host } = mount("news");
    expect(host.textContent).toContain(UI_MESSAGES.newsEmpty);
  });

  it("題に含まれる HTML の文字列は、要素にならず文字として出る", () => {
    const { host } = mount("news", { store: storeWith({ news: [newsItem("n1", "<img src=x onerror=1>")] }) });
    expect([host.querySelectorAll("img").length, host.textContent?.includes("<img src=x onerror=1>")]).toEqual([0, true]);
  });
});

describe("ローカルのパネルの構成", () => {
  it("th-panels-removed: ローカルのパネルは 予定・ニュース・設定・Todo の 4 つで、tasks・notices・chat は空。設定に天気の緯度と経度の入力は無い", () => {
    const ids = PANEL_IDS.filter((panel) => mount(panel).host.childElementCount > 0);
    const { host } = mount("settings");
    const weatherFields = Array.from(host.querySelectorAll('[name^="weather-"]'), (field) => field.getAttribute("name"));
    expect({ ids, weatherFields }).toEqual({
      ids: ["schedule", "news", "settings", "todo"],
      weatherFields: [],
    });
  });

  it("th-panel-heading: 見出しの要素を返すのは設定のパネルだけで、ほかのパネルは null", () => {
    const headings = PANEL_IDS.map((panel) => [panel, mount(panel).heading?.getAttribute("role") ?? null]);
    expect(headings).toEqual(PANEL_IDS.map((panel) => [panel, panel === "settings" ? "tablist" : null]));
  });

  it("th-panels-todo: todo のパネルには、保存データの Todo の一覧と接続の状態が渡り、送信は sendTodo、完了は mutate に届く", () => {
    const store = storeWith({ todos: [todoItem("t1", "牛乳を買う")] });
    const connected = mount("todo", { store, link: "connected" });
    connected.host.querySelector<HTMLElement>(`[${UI_ATTRIBUTE}="todo-send"]`)?.click();
    control(connected.host, "done")?.click();
    const disconnected = mount("todo", { store, link: "disconnected" });
    expect({
      titles: Array.from(connected.host.querySelectorAll(".todo-title"), (title) => title.textContent),
      sentTodos: connected.sentTodos,
      mutations: connected.mutations,
      sendButtonsWhenDisconnected: disconnected.host.querySelectorAll(`[${UI_ATTRIBUTE}="todo-send"]`).length,
    }).toEqual({
      titles: ["牛乳を買う"],
      sentTodos: [{ todoId: "t1" }],
      mutations: [{ op: "todo.toggle", id: "t1" }],
      sendButtonsWhenDisconnected: 0,
    });
  });
});

describe("設定のパネル", () => {
  it("th-settings-framing: 設定パネルで画角を胸上にして保存すると、display.framing が chest の設定を送る", () => {
    const { host, mutations } = mount("settings", { store: storeWith({ settings: DEFAULT_SETTINGS }) });
    const framing = host.querySelector<HTMLSelectElement>('select[name="framing"]');
    const before = framing?.value;
    fill(framing, "chest");
    control(host, "save")?.click();
    const sent = settingsUpdates(mutations)[0];
    expect(sent?.display).toEqual({ framing: "chest", model: DEFAULT_SETTINGS.display.model });
    expect(before).toBe(DEFAULT_SETTINGS.display.framing);
    expect(Array.from(framing?.options ?? [], (option) => [option.value, option.textContent])).toEqual([
      ["auto", "自動"],
      ["waist", "腰上"],
      ["chest", "胸上"],
    ]);
  });

  it("お部屋を閉じるのボタンは設定パネルの末尾に在り、押すとウィンドウを隠す要求だけが渡る", () => {
    const { host, mutations, hideWindow } = mount("settings");
    const hide = host.querySelector<HTMLElement>(`[${UI_ATTRIBUTE}="${UI_MARKS.windowHide}"]`);
    hide?.click();
    expect([hide?.textContent, host.lastElementChild === hide, hideWindow.mock.calls.length, mutations]).toEqual([
      UI_MESSAGES.windowHide,
      true,
      1,
      [],
    ]);
  });

  it("canHideWindow が false の時、どのタブでもお部屋を閉じるのボタンを置かない", () => {
    const placed = SETTINGS_TAB_IDS.map((tab) => mark(mount("settings", { canHideWindow: false, settingsTab: tab }).host, UI_MARKS.windowHide));
    expect(placed).toEqual(SETTINGS_TAB_IDS.map(() => null));
  });

  it("表示の操作をするまでトークンを画面に出さない", () => {
    const { host } = mount("settings");
    const textBefore = host.textContent ?? "";
    control(host, "token-reveal")?.click();
    const textAfterReveal = host.textContent ?? "";
    expect([textBefore.includes(TOKEN), textAfterReveal.includes(TOKEN)]).toEqual([false, true]);
  });

  it("複写の操作で、トークンを表示せずに渡す", () => {
    const { host, copied } = mount("settings");
    control(host, "token-copy")?.click();
    expect([copied, host.textContent?.includes(TOKEN)]).toEqual([[TOKEN], false]);
  });

  it("再発行は 2 回目の操作で実行され、新しい接続先とトークンに差し替わる", async () => {
    const renewed: McpInfo = { state: "listening", url: "http://127.0.0.1:47822/mcp", token: "tok-renewed-00112233" };
    const regenerateToken = vi.fn(async () => renewed);
    const { host } = mount("settings", {}, { regenerateToken });
    control(host, "token-reveal")?.click();
    control(host, "token-regenerate")?.click();
    const callsAfterFirst = regenerateToken.mock.calls.length;
    control(host, "token-regenerate")?.click();
    await regenerateToken.mock.results[0]?.value;
    await Promise.resolve();
    const text = host.textContent ?? "";
    expect([callsAfterFirst, regenerateToken.mock.calls.length]).toEqual([0, 1]);
    expect([text.includes(TOKEN), text.includes(renewed.token), text.includes(renewed.url)]).toEqual([false, true, true]);
  });

  it("設定を保存すると、読み上げの入切・RSS の URL・MCP の入切・Orca.app のパスが settings.update で渡る", () => {
    const { host, mutations } = mount("settings", { store: storeWith({ settings: DEFAULT_SETTINGS }) });
    toggle(control(host, "voice-enabled"), false);
    toggle(control(host, "mcp-enabled"), true);
    fill(controls(host, "feed-url")[0] ?? null, "https://example.com/feed.xml");
    fill(control(host, "orca-app-path"), "/Applications/Orca2.app");
    control(host, "save")?.click();
    const saved = settingsUpdates(mutations)[0];
    expect(saved).toEqual(
      expect.objectContaining({
        voice: expect.objectContaining({ enabled: false }),
        mcp: { enabled: true },
      }),
    );
    expect([saved?.news.feedUrls, saved?.orca.appPath]).toEqual([["https://example.com/feed.xml"], "/Applications/Orca2.app"]);
    expect(isStoreMutation(mutations[0])).toBe(true);
  });

  it("設定を保存しても、触っていない voice.irodori と orca.botName は、保存データの値のまま渡る", () => {
    const irodori = { binaryPath: "/opt/irodori", modelPath: "/opt/model.gguf", voiceFilePath: "/opt/v.voice.gguf" };
    const settings = { ...DEFAULT_SETTINGS, voice: { ...DEFAULT_SETTINGS.voice, irodori }, orca: { ...DEFAULT_SETTINGS.orca, botName: "named" } };
    const { host, mutations } = mount("settings", { store: storeWith({ settings }) });
    control(host, "save")?.click();
    const saved = settingsUpdates(mutations)[0];
    expect([saved?.voice.irodori, saved?.orca.botName]).toEqual([irodori, "named"]);
  });

  const HTTPS_REQUIRED = "https の URL を入れてください。";

  it.each(["http://example.com/feed.xml", "ftp://example.com/feed.xml", "example.com/feed.xml", "https://"])(
    "RSS の欄に https の URL でない値 %s があると、settings.update を渡さず、その欄だけに理由が出る",
    (value) => {
      const { host, mutations } = mount("settings", { store: storeWith({ settings: DEFAULT_SETTINGS }) });
      const [first, second, third] = controls(host, "feed-url");
      fill(first ?? null, "https://example.com/ok.xml");
      fill(second ?? null, value);
      control(host, "save")?.click();
      expect([settingsUpdates(mutations).length, first?.validationMessage, second?.validationMessage, third?.validationMessage]).toEqual([
        0,
        "",
        HTTPS_REQUIRED,
        "",
      ]);
    },
  );

  it("https の URL に直して保存し直すと、settings.update が渡り、理由は消える", () => {
    const { host, mutations } = mount("settings", { store: storeWith({ settings: DEFAULT_SETTINGS }) });
    const [feed] = controls(host, "feed-url");
    fill(feed ?? null, "http://example.com/feed.xml");
    control(host, "save")?.click();
    fill(feed ?? null, "https://example.com/feed.xml");
    control(host, "save")?.click();
    expect([settingsUpdates(mutations).map((settings) => settings.news.feedUrls), feed?.validationMessage]).toEqual([
      [["https://example.com/feed.xml"]],
      "",
    ]);
  });

  it("RSS の欄がすべて空なら、理由は出ず、保存できる", () => {
    const { host, mutations } = mount("settings", { store: storeWith({ settings: DEFAULT_SETTINGS }) });
    control(host, "save")?.click();
    expect([settingsUpdates(mutations).map((settings) => settings.news.feedUrls), controls(host, "feed-url").map((input) => input.validationMessage)]).toEqual([
      [[]],
      controls(host, "feed-url").map(() => ""),
    ]);
  });

  it("入力欄の文字数の上限は FIELD_CHAR_LIMITS の値で、RSS の URL の欄は STORE_LIMITS.feedUrls 個ある", () => {
    const { host } = mount("settings");
    expect([
      control(host, "voice-engine-path")?.maxLength,
      control(host, "orca-app-path")?.maxLength,
      control(host, "orca-bot-name")?.maxLength,
      mark<HTMLInputElement>(host, UI_MARKS.postalInput)?.maxLength,
      [UI_MARKS.irodoriVoicePath, UI_MARKS.irodoriBinaryPath, UI_MARKS.irodoriModelPath].map((name) => mark<HTMLInputElement>(host, name)?.maxLength),
      controls(host, "feed-url").map((input) => input.maxLength),
    ]).toEqual([
      FIELD_CHAR_LIMITS.enginePath,
      FIELD_CHAR_LIMITS.appPath,
      FIELD_CHAR_LIMITS.botName,
      FIELD_CHAR_LIMITS.postal,
      [FIELD_CHAR_LIMITS.voiceFilePath, FIELD_CHAR_LIMITS.binaryPath, FIELD_CHAR_LIMITS.modelPath],
      Array.from({ length: STORE_LIMITS.feedUrls }, () => FIELD_CHAR_LIMITS.feedUrls),
    ]);
  });
});

const TAB_ORDER: readonly SettingsTabId[] = ["weather", "voice", "display", "news", "mcp", "orca"];

const pressTabKey = (target: Element | null, key: string): void => {
  target?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
};

const selectedTabs = (host: ParentNode): readonly (string | null)[] =>
  Array.from(host.querySelectorAll('[role="tab"][aria-selected="true"]'), (tab) => tab.getAttribute(UI_ATTRIBUTE));

describe("設定のパネル: タブ", () => {
  it("th-settings-tabs: 見出しは 天気・音声・表示・ニュース・MCP・Orca・接続 の 7 つのタブで、各タブは aria-controls で tabpanel を指し、tabpanel は aria-labelledby でタブを指す", () => {
    const { host, heading } = mount("settings");
    const tabs = Array.from(heading?.querySelectorAll('[role="tab"]') ?? []);
    const links = tabs.map((tab) => {
      const panel = host.ownerDocument.getElementById(tab.getAttribute("aria-controls") ?? "");
      return {
        role: panel?.getAttribute("role"),
        back: panel?.getAttribute("aria-labelledby") === tab.id && tab.id !== "",
      };
    });
    expect({
      labels: tabs.map((tab) => tab.textContent),
      marks: tabs.map((tab) => tab.getAttribute(UI_ATTRIBUTE)),
      links,
      fieldsets: host.querySelectorAll("fieldset, legend, .panel-fieldset").length,
    }).toEqual({
      labels: ["天気", "音声", "表示", "ニュース", "MCP", "Orca", "接続"],
      marks: SETTINGS_TAB_IDS.map((tab) => `${UI_MARKS.settingsTabPrefix}${tab}`),
      links: SETTINGS_TAB_IDS.map(() => ({ role: "tabpanel", back: true })),
      fieldsets: 0,
    });
  });

  it("th-settings-tab-default: 天気のタブを選んでいる時は、天気の tabpanel だけを出し、保存のボタンを隠す。お部屋を閉じるのボタンは出す", () => {
    const { host } = mount("settings");
    expect({
      selected: selectedTabs(host),
      shown: shownTabpanels(host),
      save: isHidden(control(host, "save")),
      hide: isHidden(mark(host, UI_MARKS.windowHide)),
      placeFormInWeather: tabpanelOf(host, "weather")?.contains(host.querySelector('form[data-ui="place-form"]')),
      weatherOutsideSettingsForm: host.querySelector(".settings-form")?.contains(tabpanelOf(host, "weather")),
      othersInSettingsForm: TAB_ORDER.filter((tab) => tab !== "weather").map((tab) => host.querySelector(".settings-form")?.contains(tabpanelOf(host, tab))),
    }).toEqual({
      selected: [`${UI_MARKS.settingsTabPrefix}weather`],
      shown: [`${UI_MARKS.settingsTabpanelPrefix}weather`],
      save: true,
      hide: false,
      placeFormInWeather: true,
      weatherOutsideSettingsForm: false,
      othersInSettingsForm: [true, true, true, true, true],
    });
  });

  it("th-settings-tab-select: タブを押すとそのタブの tabpanel だけを出して selectSettingsTab を呼び、ほかのタブで書いた値は残って、保存で全部が渡る", () => {
    const { host, mutations, selectSettingsTab } = mount("settings", { store: storeWith({ settings: DEFAULT_SETTINGS }) });
    tabOf(host, "news")?.click();
    fill(controls(host, "feed-url")[0] ?? null, "https://example.com/feed.xml");
    const onNews = { shown: shownTabpanels(host), save: isHidden(control(host, "save")) };
    tabOf(host, "orca")?.click();
    fill(control(host, "orca-app-path"), "/Applications/Orca2.app");
    control(host, "save")?.click();
    const saved = settingsUpdates(mutations)[0];
    expect({
      onNews,
      selected: selectedTabs(host),
      calls: selectSettingsTab.mock.calls.map(([tab]) => tab),
      saved: [saved?.news.feedUrls, saved?.orca.appPath],
      tabIndexes: TAB_ORDER.map((tab) => tabOf(host, tab)?.getAttribute("tabindex")),
    }).toEqual({
      onNews: { shown: [`${UI_MARKS.settingsTabpanelPrefix}news`], save: false },
      selected: [`${UI_MARKS.settingsTabPrefix}orca`],
      calls: ["news", "orca"],
      saved: [["https://example.com/feed.xml"], "/Applications/Orca2.app"],
      tabIndexes: ["-1", "-1", "-1", "-1", "-1", "0"],
    });
  });

  it("th-settings-tab-initial: view の settingsTab のタブを選んだ状態で描く", () => {
    const { host, selectSettingsTab } = mount("settings", { settingsTab: "mcp" });
    expect({
      selected: selectedTabs(host),
      shown: shownTabpanels(host),
      save: isHidden(control(host, "save")),
      calls: selectSettingsTab.mock.calls.length,
    }).toEqual({
      selected: [`${UI_MARKS.settingsTabPrefix}mcp`],
      shown: [`${UI_MARKS.settingsTabpanelPrefix}mcp`],
      save: false,
      calls: 0,
    });
  });

  it("th-settings-tab-keys: 矢印・Home・End でタブを移り、フォーカスも移る。端では反対の端へ回る", () => {
    const { host, selectSettingsTab } = mount("settings");
    const focused = (): string | null => document.activeElement?.getAttribute(UI_ATTRIBUTE) ?? null;
    tabOf(host, "weather")?.focus();
    pressTabKey(tabOf(host, "weather"), "ArrowLeft");
    const wrapped = focused();
    pressTabKey(tabOf(host, "connection"), "ArrowRight");
    const forward = focused();
    pressTabKey(tabOf(host, "weather"), "End");
    const end = focused();
    pressTabKey(tabOf(host, "connection"), "Home");
    expect({ wrapped, forward, end, home: focused(), calls: selectSettingsTab.mock.calls.map(([tab]) => tab), shown: shownTabpanels(host) }).toEqual({
      wrapped: `${UI_MARKS.settingsTabPrefix}connection`,
      forward: `${UI_MARKS.settingsTabPrefix}weather`,
      end: `${UI_MARKS.settingsTabPrefix}connection`,
      home: `${UI_MARKS.settingsTabPrefix}weather`,
      calls: ["connection", "weather", "connection", "weather"],
      shown: [`${UI_MARKS.settingsTabpanelPrefix}weather`],
    });
  });

  it("th-settings-invalid-feed-tab: ほかのタブで保存して RSS の欄に https でない値が在ると、ニュースのタブへ移ってから理由を出し、保存しない", () => {
    const { host, mutations, selectSettingsTab } = mount("settings", { store: storeWith({ settings: DEFAULT_SETTINGS }), settingsTab: "news" });
    fill(controls(host, "feed-url")[0] ?? null, "http://example.com/feed.xml");
    tabOf(host, "voice")?.click();
    control(host, "save")?.click();
    expect({
      shown: shownTabpanels(host),
      selected: selectedTabs(host),
      lastCall: selectSettingsTab.mock.calls.at(-1)?.[0],
      saves: settingsUpdates(mutations).length,
      reason: controls(host, "feed-url")[0]?.validationMessage,
    }).toEqual({
      shown: [`${UI_MARKS.settingsTabpanelPrefix}news`],
      selected: [`${UI_MARKS.settingsTabPrefix}news`],
      lastCall: "news",
      saves: 0,
      reason: "https の URL を入れてください。",
    });
  });
});

const CLIENT_TOKEN = "q7Vt2Lm9Xc4Rb8Np1Kd6Hs3Fw0Jy5Gz-Ua_Te2Ok8Bi";
const SAVED_TOKEN = "Zr4Wq8Ys2Tn6Mk0Pj3Hg7Fd1Cb5Xv9Lu-Ea_Ri4Oo2N";
const LAN_URL = "http://192.168.0.120:47821";

const connectionWith = (patch: Partial<LocalPanelView["connection"]>): LocalPanelView["connection"] => ({ ...LOCAL_CONNECTION, ...patch });

const remoteFieldsHidden = (host: ParentNode) => ({
  url: isHidden(mark(host, UI_MARKS.connectionUrl)?.closest("label")),
  token: isHidden(mark(host, UI_MARKS.connectionToken)?.closest("label")),
});

const modeOptions = (host: ParentNode): readonly (readonly [string, string | null])[] =>
  Array.from(mark<HTMLSelectElement>(host, UI_MARKS.connectionMode)?.options ?? [], (option) => [option.value, option.textContent] as const);

describe("設定のパネル: 接続のタブ", () => {
  it("th-connection-tab: localSupported が true なら connection-mode は local と remote で、remote を選ぶと connection-url と password の connection-token が出る。false なら remote だけ。接続の form は設定の form と別で、設定の保存のボタンは隠れる", () => {
    const { host } = mount("settings", { settingsTab: "connection" });
    const form = mark(host, UI_MARKS.connectionForm);
    const desktop = {
      options: modeOptions(host),
      local: remoteFieldsHidden(host),
      separate: form?.tagName === "FORM" && host.querySelector(".settings-form")?.contains(form) === false,
      inTab: tabpanelOf(host, "connection")?.contains(form),
      settingsSave: isHidden(control(host, "save")),
    };
    fill(mark<HTMLSelectElement>(host, UI_MARKS.connectionMode), "remote");
    const remote = { fields: remoteFieldsHidden(host), tokenType: mark<HTMLInputElement>(host, UI_MARKS.connectionToken)?.type };
    const mobile = mount("settings", { settingsTab: "connection", connection: connectionWith({ config: null, localSupported: false }) });
    expect({ desktop, remote, mobile: { options: modeOptions(mobile.host).map(([value]) => value), fields: remoteFieldsHidden(mobile.host) } }).toEqual({
      desktop: {
        options: [
          ["local", UI_MESSAGES.connectionLocal],
          ["remote", UI_MESSAGES.connectionRemote],
        ],
        local: { url: true, token: true },
        separate: true,
        inTab: true,
        settingsSave: true,
      },
      remote: { fields: { url: false, token: false }, tokenType: "password" },
      mobile: { options: ["remote"], fields: { url: false, token: false } },
    });
  });

  it("th-connection-tab: 保存で saveConnection({ mode, url, token }) を呼び、local では url と token を空で渡す。設定の保存はしない。トークンの値は textContent に出ない", () => {
    const { host, saveConnection, mutations } = mount("settings", {
      settingsTab: "connection",
      connection: connectionWith({ config: { mode: "remote", url: "http://192.168.0.10:47821", token: SAVED_TOKEN } }),
    });
    const token = mark<HTMLInputElement>(host, UI_MARKS.connectionToken);
    const prefilled = { mode: mark<HTMLSelectElement>(host, UI_MARKS.connectionMode)?.value, token: token?.value };
    fill(mark<HTMLInputElement>(host, UI_MARKS.connectionUrl), LAN_URL);
    fill(token, CLIENT_TOKEN);
    mark(host, UI_MARKS.connectionSave)?.click();
    const saved = saveConnection.mock.calls.map(([config]) => config);
    expect(saved).toEqual([{ mode: "remote", url: LAN_URL, token: CLIENT_TOKEN }]);
    fill(mark<HTMLSelectElement>(host, UI_MARKS.connectionMode), "local");
    mark(host, UI_MARKS.connectionSave)?.click();
    expect({
      prefilled,
      last: saveConnection.mock.calls.at(-1)?.[0],
      settingsSaves: settingsUpdates(mutations).length,
      shownTokens: [SAVED_TOKEN, CLIENT_TOKEN].map((value) => host.textContent?.includes(value)),
    }).toEqual({
      prefilled: { mode: "remote", token: SAVED_TOKEN },
      last: { mode: "local", url: "", token: "" },
      settingsSaves: 0,
      shownTokens: [false, false],
    });
  });

  const STATE_TEXTS: readonly (readonly [RelayConnectionState, string])[] = [
    ["connecting", UI_MESSAGES.connectionStateConnecting],
    ["open", UI_MESSAGES.connectionStateOpen],
    ["reconnecting", UI_MESSAGES.connectionStateReconnecting],
    ["unauthorized", UI_MESSAGES.connectionStateUnauthorized],
    ["not-configured", UI_MESSAGES.connectionStateNotConfigured],
  ];

  it.each(STATE_TEXTS)("th-connection-tab: 失敗が無く接続の状態が %s の時、connection-status はその状態の文", (state, expected) => {
    const { host } = mount("settings", { settingsTab: "connection", connection: connectionWith({ state }) });
    expect(textOf(host, UI_MARKS.connectionStatus)).toBe(expected);
  });

  const FAILURE_TEXTS: readonly (readonly [ConnectionFailure, string])[] = [
    ["connection-invalid-url", UI_MESSAGES.connectionInvalidUrl],
    ["connection-invalid-token", UI_MESSAGES.connectionInvalidToken],
    ["connection-local-unsupported", UI_MESSAGES.connectionLocalUnsupported],
    ["connection-io", UI_MESSAGES.connectionIo],
    ["local-relay-failed", UI_MESSAGES.connectionLocalFailed],
  ];

  it.each(FAILURE_TEXTS)("th-connection-tab: 失敗が %s の時、connection-status は接続の状態でなく失敗の文", (error, expected) => {
    const { host } = mount("settings", { settingsTab: "connection", connection: connectionWith({ state: "not-configured", error }) });
    expect(textOf(host, UI_MARKS.connectionStatus)).toBe(expected);
  });
});

const ENGINE_FIELDS = {
  aivis: ["voice-style", "voice-engine-path"],
  irodori: [UI_MARKS.irodoriVoicePath, UI_MARKS.irodoriBinaryPath, UI_MARKS.irodoriModelPath],
} as const;

const engineFieldsHidden = (host: ParentNode) => ({
  aivis: ENGINE_FIELDS.aivis.map((name) => isHidden(control(host, name)?.closest("label"))),
  irodori: ENGINE_FIELDS.irodori.map((name) => isHidden(mark(host, name)?.closest("label"))),
  install: isHidden(mark(host, "tts-install")),
});

const irodoriSettings = (): StoreData => storeWith({ settings: { ...DEFAULT_SETTINGS, voice: { ...DEFAULT_SETTINGS.voice, engine: "irodori" } } });

describe("設定のパネル: エンジンごとの欄", () => {
  it("th-voice-engine-fields: aivis の時は話者スタイルとエンジンのパスだけを、irodori の時は導入の欄と 3 つのパスだけを出す", () => {
    const aivis = mount("settings", { store: storeWith({ settings: DEFAULT_SETTINGS }), settingsTab: "voice" }).host;
    const aivisView = engineFieldsHidden(aivis);
    const irodori = mount("settings", { store: irodoriSettings(), settingsTab: "voice" }).host;
    expect({ aivis: aivisView, irodori: engineFieldsHidden(irodori) }).toEqual({
      aivis: { aivis: [false, false], irodori: [true, true, true], install: true },
      irodori: { aivis: [true, true], irodori: [false, false, false], install: false },
    });
  });

  it("th-voice-engine-fields: エンジンのプルダウンを替えるとすぐに出す欄が替わり、隠した欄の値は残って保存で渡る", () => {
    const settings = { ...DEFAULT_SETTINGS, voice: { ...DEFAULT_SETTINGS.voice, enginePath: "/opt/aivis" } };
    const { host, mutations } = mount("settings", { store: storeWith({ settings }), settingsTab: "voice" });
    fill(mark<HTMLInputElement>(host, UI_MARKS.irodoriVoicePath), "/v.voice.gguf");
    fill(mark<HTMLSelectElement>(host, UI_MARKS.ttsEngineSelect), "irodori");
    const afterSwitch = engineFieldsHidden(host);
    control(host, "save")?.click();
    const saved = settingsUpdates(mutations)[0];
    expect({ afterSwitch, saved: [saved?.voice.engine, saved?.voice.enginePath, saved?.voice.irodori.voiceFilePath] }).toEqual({
      afterSwitch: { aivis: [true, true], irodori: [false, false, false], install: false },
      saved: ["irodori", "/opt/aivis", "/v.voice.gguf"],
    });
  });

  it("th-settings-sync: change を出さずに値を書き換えた後でも、syncSettingsPanel でエンジンの欄と試し聞きのボタンが値に合う", () => {
    const { host } = mount("settings", { store: storeWith({ settings: DEFAULT_SETTINGS }), settingsTab: "voice" });
    const engine = mark<HTMLSelectElement>(host, UI_MARKS.ttsEngineSelect);
    const enabled = control(host, "voice-enabled");
    if (engine !== null) engine.value = "irodori";
    if (enabled !== null) enabled.checked = false;
    const before = { fields: engineFieldsHidden(host), test: mark<HTMLButtonElement>(host, UI_MARKS.ttsTest)?.disabled };
    syncSettingsPanel(host);
    expect({ before, after: { fields: engineFieldsHidden(host), test: mark<HTMLButtonElement>(host, UI_MARKS.ttsTest)?.disabled } }).toEqual({
      before: { fields: { aivis: [false, false], irodori: [true, true, true], install: true }, test: false },
      after: { fields: { aivis: [true, true], irodori: [false, false, false], install: false }, test: true },
    });
  });
});

describe("設定のパネル: 試し聞き", () => {
  it("th-tts-test: 試し聞きのボタンと状態の欄は音声のタブに在り、押すと保存していない音声の欄の値で testVoice を 1 回呼ぶ。設定の保存はしない", () => {
    const { host, testVoice, mutations } = mount("settings", { store: storeWith({ settings: DEFAULT_SETTINGS }), settingsTab: "voice" });
    fill(mark<HTMLSelectElement>(host, UI_MARKS.ttsEngineSelect), "irodori");
    fill(mark<HTMLInputElement>(host, UI_MARKS.irodoriModelPath), "/opt/model.gguf");
    fill(controls(host, "feed-url")[0] ?? null, "http://example.com/feed.xml");
    const button = mark<HTMLButtonElement>(host, UI_MARKS.ttsTest);
    button?.click();
    const voice = testVoice.mock.calls[0]?.[0];
    expect({
      inVoiceTab: [tabpanelOf(host, "voice")?.contains(button ?? null), tabpanelOf(host, "voice")?.contains(mark(host, UI_MARKS.ttsTestStatus))],
      type: button?.type,
      label: button?.textContent,
      statusRole: mark(host, UI_MARKS.ttsTestStatus)?.getAttribute("role"),
      calls: testVoice.mock.calls.length,
      voice: [voice?.engine, voice?.irodori.modelPath, voice?.enabled],
      mutations,
    }).toEqual({
      inVoiceTab: [true, true],
      type: "button",
      label: UI_MESSAGES.ttsTest,
      statusRole: "status",
      calls: 1,
      voice: ["irodori", "/opt/model.gguf", true],
      mutations: [],
    });
  });

  it("th-tts-test: 読み上げを使うのチェックを外している間は押せず、チェックを替えるとすぐに押せる押せないが替わる", () => {
    const disabledStore = storeWith({ settings: { ...DEFAULT_SETTINGS, voice: { ...DEFAULT_SETTINGS.voice, enabled: false } } });
    const { host, testVoice } = mount("settings", { store: disabledStore, settingsTab: "voice" });
    const button = (): HTMLButtonElement | null => mark<HTMLButtonElement>(host, UI_MARKS.ttsTest);
    const initial = button()?.disabled;
    button()?.click();
    toggle(control(host, "voice-enabled"), true);
    const afterCheck = button()?.disabled;
    toggle(control(host, "voice-enabled"), false);
    expect({ initial, afterCheck, afterUncheck: button()?.disabled, calls: testVoice.mock.calls.length }).toEqual({
      initial: true,
      afterCheck: false,
      afterUncheck: true,
      calls: 0,
    });
  });

  it.each([
    [{ phase: "idle" }, "", false],
    [{ phase: "running" }, UI_MESSAGES.ttsTestRunning, true],
    [{ phase: "played", engine: "irodori" }, `${UI_MESSAGES.ttsTestPlayed}${UI_MESSAGES.ttsEngineIrodori}`, false],
    [{ phase: "played", engine: "aivis" }, `${UI_MESSAGES.ttsTestPlayed}${UI_MESSAGES.ttsEngineAivis}`, false],
    [{ phase: "unavailable" }, UI_MESSAGES.ttsTestFailed, false],
    [{ phase: "muted" }, UI_MESSAGES.ttsTestMuted, false],
    [{ phase: "save-failed" }, UI_MESSAGES.ttsTestSaveFailed, false],
  ] as const)("th-tts-test-status: %j の時は状態の欄に %j を出し、押せない状態は %s", (voiceTest, text, disabled) => {
    const { host, testVoice } = mount("settings", { store: storeWith({ settings: DEFAULT_SETTINGS }), settingsTab: "voice", voiceTest });
    mark<HTMLButtonElement>(host, UI_MARKS.ttsTest)?.click();
    expect({ text: textOf(host, UI_MARKS.ttsTestStatus), disabled: mark<HTMLButtonElement>(host, UI_MARKS.ttsTest)?.disabled, calls: testVoice.mock.calls.length }).toEqual({
      text,
      disabled,
      calls: disabled ? 0 : 1,
    });
  });
});

const PREFECTURE_NONE = UI_MESSAGES.prefectureNone;

const optionNamed = (select: HTMLSelectElement | null, name: string): HTMLOptionElement | null =>
  Array.from(select?.options ?? []).find((option) => option.textContent === name) ?? null;

const selectedName = (host: ParentNode): string | null => {
  const select = mark<HTMLSelectElement>(host, UI_MARKS.prefectureSelect);
  return select?.selectedOptions[0]?.textContent ?? null;
};

const weatherStore = (weather: StoreData["settings"]["weather"]): StoreData =>
  storeWith({ settings: { ...DEFAULT_SETTINGS, weather } });

const SEARCH_STORE = storeWith({ settings: DEFAULT_SETTINGS });

const candidate = (prefecture: string, label: string, latitude: number, longitude: number): PlaceCandidate => ({
  prefecture,
  label,
  latitude,
  longitude,
});

const searchPostal = async (host: ParentNode, input: string): Promise<void> => {
  fill(mark<HTMLInputElement>(host, UI_MARKS.postalInput), input);
  mark(host, UI_MARKS.postalSearch)?.click();
  await settle();
};

describe("郵便番号の検索結果の判定", () => {
  const CHIYODA = candidate("東京都", "千代田区千代田", 35.69, 139.75);
  const KIZU = candidate("京都府", "木津川市", 34.74, 135.85);
  const NARA = candidate("奈良県", "奈良市", 34.7, 135.8);

  it("th-place-postal: 候補が 1 件なら、その地点を保存する対象にして、検索の状態は idle に戻る。2 件以上なら保存せず、候補から選ばせる状態になる", () => {
    expect({
      single: settlePostal({ ok: true, value: [CHIYODA] }),
      several: settlePostal({ ok: true, value: [KIZU, NARA] }),
    }).toEqual({
      single: { search: { phase: "idle" }, save: { latitude: 35.69, longitude: 139.75, cityLabel: "千代田区千代田" } },
      several: { search: { phase: "choose", candidates: [KIZU, NARA] }, save: null },
    });
  });

  it("th-place-postal-errors: 失敗はそのコードの failed 状態になり、候補が 0 件なら postal-not-found になる。どれも保存しない", () => {
    expect({
      timeout: settlePostal({ ok: false, code: "postal-timeout" }),
      forbidden: settlePostal({ ok: false, code: "relay-unauthorized" }),
      none: settlePostal({ ok: true, value: [] }),
    }).toEqual({
      timeout: { search: { phase: "failed", code: "postal-timeout" }, save: null },
      forbidden: { search: { phase: "failed", code: "relay-unauthorized" }, save: null },
      none: { search: { phase: "failed", code: "postal-not-found" }, save: null },
    });
  });
});

describe("設定のパネル: 天気の地点", () => {
  it("th-place-prefecture: 都道府県のプルダウンは 先頭 + 47 件で、北海道を選ぶと緯度 43.0642・経度 141.3469・都市名 北海道 で設定を保存する。緯度と経度の入力は無い", () => {
    const { host, places, mutations } = mount("settings", { store: SEARCH_STORE });
    const select = mark<HTMLSelectElement>(host, UI_MARKS.prefectureSelect);
    fill(select, optionNamed(select, "北海道")?.value ?? "missing");
    expect({
      options: select?.options.length,
      saved: places,
      mutations: mutations.length,
      latInput: control(host, "weather-latitude"),
      lonInput: control(host, "weather-longitude"),
      unnamed: select?.hasAttribute("name"),
    }).toEqual({
      options: 48,
      saved: [{ latitude: 43.0642, longitude: 141.3469, cityLabel: "北海道" }],
      mutations: 0,
      latInput: null,
      lonInput: null,
      unnamed: false,
    });
  });

  it("th-place-selected: 設定の座標が PREFECTURES と一致すればその都道府県が選ばれ、一致しなければ先頭（都道府県を選ぶ）。先頭を選んでも保存しない", () => {
    const matched = selectedName(mount("settings", { store: weatherStore({ latitude: 43.0642, longitude: 141.3469, cityLabel: "札幌" }) }).host);
    const afterPostal = mount("settings", { store: weatherStore({ latitude: 35.69, longitude: 139.75, cityLabel: "千代田区千代田" }) });
    const unmatched = selectedName(afterPostal.host);
    const none = mount("settings", { store: weatherStore({ latitude: 43.0642, longitude: 141.3469, cityLabel: "札幌" }) });
    fill(mark<HTMLSelectElement>(none.host, UI_MARKS.prefectureSelect), "");
    const savesOnNone = none.places.length + settingsUpdates(none.mutations).length;
    expect([matched, unmatched, savesOnNone]).toEqual(["北海道", PREFECTURE_NONE, 0]);
  });

  it("th-place-postal: 検索のボタンは、入力した文字列のまま lookupPostal を 1 回呼び、設定を保存しない", async () => {
    const { host, lookups, places, mutations } = mount("settings", { store: SEARCH_STORE });
    await searchPostal(host, "１００－０００１");
    expect({ lookups, places: places.length, mutations: mutations.length }).toEqual({ lookups: ["１００－０００１"], places: 0, mutations: 0 });
  });

  it("th-place-postal: 候補の状態は候補のボタンを出し、選ぶと選んだ地点を savePlace に渡す。選ぶまで保存しない", () => {
    const postal: PostalSearch = {
      phase: "choose",
      candidates: [candidate("京都府", "木津川市", 34.74, 135.85), candidate("奈良県", "奈良市", 34.7, 135.8)],
    };
    const { host, places, mutations } = mount("settings", { store: SEARCH_STORE, postal });
    const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>(`[${UI_ATTRIBUTE}="${UI_MARKS.postalCandidates}"] button`));
    const placesBeforePick = places.length;
    buttons[1]?.click();
    expect({ buttons: buttons.map((button) => button.textContent), placesBeforePick, picked: places, mutations: mutations.length }).toEqual({
      buttons: ["京都府木津川市", "奈良県奈良市"],
      placesBeforePick: 0,
      picked: [{ latitude: 34.7, longitude: 135.8, cityLabel: "奈良市" }],
      mutations: 0,
    });
  });

  const STATES: readonly {
    readonly name: string;
    readonly postal: PostalSearch;
    readonly status: string;
    readonly disabled: boolean;
    readonly buttons: number;
  }[] = [
    { name: "idle", postal: { phase: "idle" }, status: "", disabled: false, buttons: 0 },
    { name: "searching", postal: { phase: "searching" }, status: UI_MESSAGES.postalSearching, disabled: true, buttons: 0 },
    { name: "choose", postal: { phase: "choose", candidates: [candidate("東京都", "千代田区千代田", 35.69, 139.75)] }, status: "", disabled: false, buttons: 1 },
  ];

  it.each(STATES)("th-place-postal: $name の状態は、postal-status の文・検索のボタンの押せる押せない・候補のボタンの数を、状態のとおりに出す", ({ postal, status, disabled, buttons }) => {
    const { host } = mount("settings", { store: SEARCH_STORE, postal });
    expect({
      status: textOf(host, UI_MARKS.postalStatus),
      disabled: mark<HTMLButtonElement>(host, UI_MARKS.postalSearch)?.disabled,
      buttons: host.querySelectorAll(`[${UI_ATTRIBUTE}="${UI_MARKS.postalCandidates}"] button`).length,
    }).toEqual({ status, disabled, buttons });
  });

  it.each([
    ["postal-invalid", UI_MESSAGES.postalInvalid],
    ["postal-not-found", UI_MESSAGES.postalNotFound],
    ["postal-network", UI_MESSAGES.postalFailed],
    ["postal-timeout", UI_MESSAGES.postalFailed],
    ["postal-too-large", UI_MESSAGES.postalFailed],
    ["postal-bad-response", UI_MESSAGES.postalFailed],
    ["relay-invalid-payload", UI_MESSAGES.postalFailed],
    ["relay-unauthorized", UI_MESSAGES.postalFailed],
  ] as const)("th-place-postal-errors: 失敗の状態 %s は、コードごとの文を出し、設定を変えない。出典の文は常に在る", (code, message) => {
    const { host, places, mutations } = mount("settings", { store: SEARCH_STORE, postal: { phase: "failed", code } });
    expect({
      status: textOf(host, UI_MARKS.postalStatus),
      disabled: mark<HTMLButtonElement>(host, UI_MARKS.postalSearch)?.disabled,
      saves: places.length + mutations.length,
      credit: textOf(host, UI_MARKS.postalCredit),
    }).toEqual({ status: message, disabled: false, saves: 0, credit: POSTAL.credit });
  });

  it("th-place-postal: 検索の入力と出典は、設定の保存の form の外の別の form に在り、現在の地点は都市名を出す。検索の submit は設定を保存しない", async () => {
    const { host, mutations } = mount("settings", { store: weatherStore({ latitude: 35.69, longitude: 139.75, cityLabel: "千代田区千代田" }) });
    const placeForm = host.querySelector<HTMLFormElement>('form[data-ui="place-form"]');
    const settingsForm = host.querySelector<HTMLFormElement>(".settings-form");
    fill(mark<HTMLInputElement>(host, UI_MARKS.postalInput), "1000001");
    placeForm?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    const placeMarks = [
      UI_MARKS.placeCurrent,
      UI_MARKS.prefectureSelect,
      UI_MARKS.postalInput,
      UI_MARKS.postalSearch,
      UI_MARKS.postalStatus,
      UI_MARKS.postalCandidates,
      UI_MARKS.postalCredit,
    ];
    expect({
      current: textOf(host, UI_MARKS.placeCurrent),
      inPlaceForm: placeMarks.map((name) => placeForm?.contains(mark(host, name)) ?? false),
      inSettingsForm: placeMarks.map((name) => settingsForm?.contains(mark(host, name)) ?? true),
      saves: settingsUpdates(mutations).length,
    }).toEqual({
      current: "千代田区千代田",
      inPlaceForm: placeMarks.map(() => true),
      inSettingsForm: placeMarks.map(() => false),
      saves: 0,
    });
  });
});

describe("設定のパネル: 音声と Orca", () => {
  it("th-voice-engine: エンジンのプルダウンで Irodori-TTS を選ぶと voice.engine が irodori で保存され、声のファイルのパスを入れると voice.irodori.voiceFilePath が保存される", () => {
    const { host, mutations } = mount("settings", { store: storeWith({ settings: DEFAULT_SETTINGS }) });
    const engine = mark<HTMLSelectElement>(host, UI_MARKS.ttsEngineSelect);
    const labels = Array.from(engine?.options ?? [], (option) => [option.value, option.textContent]);
    fill(engine, "irodori");
    control(host, "save")?.click();
    fill(mark<HTMLInputElement>(host, UI_MARKS.irodoriVoicePath), "/v.voice.gguf");
    fill(mark<HTMLInputElement>(host, UI_MARKS.irodoriBinaryPath), "/opt/irodori");
    fill(mark<HTMLInputElement>(host, UI_MARKS.irodoriModelPath), "/opt/model.gguf");
    control(host, "save")?.click();
    const saved = settingsUpdates(mutations);
    expect([saved[0]?.voice.engine, saved[1]?.voice.irodori.voiceFilePath]).toEqual(["irodori", "/v.voice.gguf"]);
    expect({
      labels,
      irodori: saved[1]?.voice.irodori,
      aivisFields: [control(host, "voice-engine-path"), control(host, "voice-style")].map((field) => field !== null),
    }).toEqual({
      labels: [
        ["aivis", UI_MESSAGES.ttsEngineAivis],
        ["irodori", UI_MESSAGES.ttsEngineIrodori],
      ],
      irodori: { binaryPath: "/opt/irodori", modelPath: "/opt/model.gguf", voiceFilePath: "/v.voice.gguf" },
      aivisFields: [true, true],
    });
  });

  describe("Irodori-TTS のパスの欄", () => {
    const INSTALLED = { executable: "/data/tts/runtime/speech", modelPath: "/data/tts/models/model.gguf" };
    const READY = installStatus({ phase: "ready", installedPaths: INSTALLED });
    const PATH_MARKS = [UI_MARKS.irodoriBinaryPath, UI_MARKS.irodoriModelPath, UI_MARKS.irodoriVoicePath] as const;
    const fieldOf = (host: ParentNode, name: string): Element | null => mark(host, name)?.closest("label") ?? null;
    const probe = (host: ParentNode) =>
      PATH_MARKS.map((name) => ({
        placeholder: mark<HTMLInputElement>(host, name)?.getAttribute("placeholder") ?? null,
        installed: fieldOf(host, name)?.querySelector(".field-installed:not([hidden])")?.textContent ?? null,
      }));

    it("th-voice-irodori-hints: 実行ファイル・モデル・声のファイルの欄の下に、空欄の時の動きのヒントを出す", () => {
      const { host } = mount("settings");
      expect(PATH_MARKS.map((name) => fieldOf(host, name)?.querySelector("small.field-hint")?.textContent)).toEqual([
        "空欄のときは導入済みの実行ファイルを自動で使います（別の実行ファイルを使うときだけ入力）。",
        "空欄のときは導入済みのモデルを自動で使います（別のモデルを使うときだけ入力）。",
        "空欄のときはモデルまかせの声で読み上げます（.voice.gguf を作ったときだけ入力）。",
      ]);
    });

    it("th-voice-irodori-installed: 導入済みなら、実行ファイルとモデルの欄の placeholder と欄の下に導入済みのパスを出し、声のファイルの欄には出さない", () => {
      const { host } = mount("settings", { ttsInstall: READY });
      expect(probe(host)).toEqual([
        { placeholder: INSTALLED.executable, installed: `導入済み: ${INSTALLED.executable}` },
        { placeholder: INSTALLED.modelPath, installed: `導入済み: ${INSTALLED.modelPath}` },
        { placeholder: null, installed: null },
      ]);
    });

    it("th-voice-irodori-installed: 導入の状態が ready に変わった時と absent に戻った時に、placeholder と導入済みの行が変わり、入力中の値は残る", () => {
      const { host, actions } = mount("settings");
      fill(mark<HTMLInputElement>(host, UI_MARKS.irodoriModelPath), "/書きかけ.gguf");
      const before = probe(host);
      refreshTtsInstall(host, READY, false, actions);
      const ready = probe(host);
      refreshTtsInstall(host, ABSENT, false, actions);
      const removed = probe(host);
      const empty = PATH_MARKS.map(() => ({ placeholder: null, installed: null }));
      expect({ before, ready: ready.map((entry) => entry.placeholder), removed, draft: mark<HTMLInputElement>(host, UI_MARKS.irodoriModelPath)?.value }).toEqual({
        before: empty,
        ready: [INSTALLED.executable, INSTALLED.modelPath, null],
        removed: empty,
        draft: "/書きかけ.gguf",
      });
    });
  });

  it("th-voice-install-ui: absent では、同意のチェックを入れるまで取得のボタンを押せず、入れて押すと ttsInstallStart を呼ぶ。取得中は進み具合（50% と 823.7 / 1647.5 MB）と取り消しを出し、取得と削除を出さない。ready では削除を出し、1 度押すと文が ttsRemoveConfirm に変わるだけで、もう 1 度押すと ttsInstallRemove を呼ぶ", () => {
    const { host, actions, ttsInstallStart, ttsInstallCancel, ttsInstallRemove, setTtsConsent } = mount("settings", { ttsInstall: ABSENT, ttsConsent: false });
    const start = mark<HTMLButtonElement>(host, UI_MARKS.ttsInstallStart);
    const consent = mark<HTMLInputElement>(host, UI_MARKS.ttsConsent);
    const disabledBeforeConsent = start?.disabled;
    start?.click();
    const startedWhileDisabled = ttsInstallStart.mock.calls.length;
    consent?.click();
    const consentCalls = setTtsConsent.mock.calls;
    const enabledAfterConsent = start?.disabled === false;
    start?.click();
    const started = ttsInstallStart.mock.calls.length;

    const downloading = installStatus({ phase: "downloading-model", receivedBytes: 823745648, totalBytes: IRODORI_MODEL.bytes });
    refreshTtsInstall(host, downloading, true, actions);
    const section = mark(host, "tts-install");
    const whileDownloading = Array.from(section?.querySelectorAll("button") ?? [], (button) => button.getAttribute(UI_ATTRIBUTE));
    const progress = textOf(host, UI_MARKS.ttsInstallProgress);
    mark(host, UI_MARKS.ttsInstallCancel)?.click();

    refreshTtsInstall(host, installStatus({ phase: "ready" }), true, actions);
    const remove = mark<HTMLButtonElement>(host, UI_MARKS.ttsInstallRemove);
    const idleLabel = remove?.textContent;
    remove?.click();
    const armed = { label: remove?.textContent, calls: ttsInstallRemove.mock.calls.length };
    remove?.click();
    const removed = ttsInstallRemove.mock.calls.length;

    expect({ disabledBeforeConsent, started, progress, whileDownloading, removed }).toEqual({
      disabledBeforeConsent: true,
      started: 1,
      progress: "50% 823.7 / 1647.5 MB",
      whileDownloading: ["tts-install-cancel"],
      removed: 1,
    });
    expect({
      startedWhileDisabled,
      consentCalls,
      enabledAfterConsent,
      cancelled: ttsInstallCancel.mock.calls.length,
      idleLabel,
      armed,
    }).toEqual({
      startedWhileDisabled: 0,
      consentCalls: [[true]],
      enabledAfterConsent: true,
      cancelled: 1,
      idleLabel: UI_MESSAGES.ttsRemove,
      armed: { label: UI_MESSAGES.ttsRemoveConfirm, calls: 0 },
    });
  });

  it("th-voice-install-ui: 導入の欄は音声のタブの中に在り、同意のチェックに name は無く、どの描き直しの後も取得のボタンの disabled は同意の状態と一致する", () => {
    const { host, actions } = mount("settings", { ttsInstall: ABSENT, ttsConsent: true });
    const section = mark(host, "tts-install");
    const consentOf = () => mark<HTMLInputElement>(host, UI_MARKS.ttsConsent);
    const startOf = () => mark<HTMLButtonElement>(host, UI_MARKS.ttsInstallStart);
    const initial = [consentOf()?.checked, startOf()?.disabled];
    refreshTtsInstall(host, installStatus({ phase: "failed", failure: "tts-install-network" }), false, actions);
    const afterFailedWithoutConsent = [consentOf()?.checked, startOf()?.disabled];
    refreshTtsInstall(host, installStatus({ phase: "failed", failure: "tts-install-network" }), true, actions);
    const afterFailedWithConsent = [consentOf()?.checked, startOf()?.disabled];
    consentOf()?.click();
    const afterUncheck = [consentOf()?.checked, startOf()?.disabled];
    expect({
      inVoiceTab: section?.closest('[role="tabpanel"]') === tabpanelOf(host, "voice") && section?.isConnected === true,
      consentName: consentOf()?.hasAttribute("name"),
      initial,
      afterFailedWithoutConsent,
      afterFailedWithConsent,
      afterUncheck,
    }).toEqual({
      inVoiceTab: true,
      consentName: false,
      initial: [true, false],
      afterFailedWithoutConsent: [false, true],
      afterFailedWithConsent: [true, false],
      afterUncheck: [false, true],
    });
  });

  it.each([
    ["unsupported", []],
    ["absent", ["tts-install-start"]],
    ["downloading-runtime", ["tts-install-cancel"]],
    ["downloading-model", ["tts-install-cancel"]],
    ["verifying", []],
    ["ready", ["tts-install-remove"]],
    ["failed", ["tts-install-start", "tts-install-remove"]],
  ] as const)("th-voice-install-states: %s の状態で出す操作は %j だけ", (phase, expected) => {
    const { host } = mount("settings", { ttsInstall: installStatus({ phase, failure: phase === "failed" ? "tts-install-disk" : null }) });
    const section = mark(host, "tts-install");
    const buttons = Array.from(section?.querySelectorAll("button") ?? [], (button) => button.getAttribute(UI_ATTRIBUTE));
    expect({ buttons, status: textOf(host, UI_MARKS.ttsInstallStatus)?.includes(TTS_PHASE_MESSAGES[phase]) }).toEqual({ buttons: [...expected], status: true });
  });

  it("th-voice-install-states: 進み具合は取得中だけに出て、全体の量が 0 の時は百分率を出さない", () => {
    const withTotal = mount("settings", { ttsInstall: installStatus({ phase: "downloading-runtime", receivedBytes: 1000000, totalBytes: 4000000 }) });
    const withoutTotal = mount("settings", { ttsInstall: installStatus({ phase: "downloading-runtime", receivedBytes: 1000000, totalBytes: 0 }) });
    const ready = mount("settings", { ttsInstall: installStatus({ phase: "ready" }) });
    expect([textOf(withTotal.host, UI_MARKS.ttsInstallProgress), textOf(withoutTotal.host, UI_MARKS.ttsInstallProgress)?.includes("%"), mark(ready.host, UI_MARKS.ttsInstallProgress)]).toEqual([
      "25% 1.0 / 4.0 MB",
      false,
      null,
    ]);
  });

  it("th-voice-install-states: unsupported では取得のボタンが DOM に無く「この機械では自動ダウンロードに対応していません…」を出す。failed では失敗コードの文を出す。利用の条件の文はどの状態でも在る", () => {
    const unsupported = mount("settings", { ttsInstall: installStatus({ phase: "unsupported" }) }).host;
    const failed = mount("settings", { ttsInstall: installStatus({ phase: "failed", failure: "tts-install-checksum" }) }).host;
    const absent = mount("settings").host;
    const detail = (host: ParentNode): string | null =>
      host.querySelector(`[${UI_ATTRIBUTE}="${UI_MARKS.ttsInstallStatus}"] .tts-install-detail`)?.textContent ?? null;
    const ethics = [unsupported, failed, absent].map((host) => {
      const text = textOf(host, UI_MARKS.ttsEthics) ?? "";
      return text.includes(UI_MESSAGES.ttsEthics) && text.includes(UI_MESSAGES.ttsLicense);
    });
    expect({
      startButton: mark(unsupported, UI_MARKS.ttsInstallStart),
      unsupported: detail(unsupported),
      failed: detail(failed),
      ethics,
    }).toEqual({
      startButton: null,
      unsupported: UI_MESSAGES.ttsUnsupported,
      failed: TTS_FAILURE_MESSAGES["tts-install-checksum"],
      ethics: [true, true, true],
    });
  });

  it("th-orca-bot-name: ボットの名前を入れると orca.botName が保存される", () => {
    const { host, mutations } = mount("settings", { store: storeWith({ settings: DEFAULT_SETTINGS }) });
    fill(control(host, "orca-bot-name"), "named");
    control(host, "save")?.click();
    const saved = settingsUpdates(mutations)[0];
    expect(saved?.orca.botName).toBe("named");
  });
});

const MINI_COSTUME: ModelRef = { source: "user", id: "mini-costume" };
const BROKEN_CLIP_CYCLE: ModelRef = { source: "user", id: "broken-clip-cycle" };

const modelEntry = (ref: ModelRef, displayName: string, patch: Partial<ModelEntry> = {}): ModelEntry => ({
  ref,
  displayName,
  state: "ready",
  problem: null,
  rootUrl: `app://room/models/${ref.source}/${ref.id}/`,
  backgroundUrl: "app://room/assets/background/room_bg.jpg",
  ...patch,
});

const VIOLET_ENTRY = modelEntry(DEFAULT_MODEL, "Violet Gothic");
const MINI_COSTUME_ENTRY = modelEntry(MINI_COSTUME, "Mini Costume");

const CATALOG: ModelCatalog = {
  entries: [
    VIOLET_ENTRY,
    MINI_COSTUME_ENTRY,
    modelEntry(BROKEN_CLIP_CYCLE, "Broken Clip Cycle", { state: "invalid", problem: "clip-chain" }),
  ],
  userDir: "/Users/me/Library/Application Support/character-room/models",
};

const modelStore = (model: ModelRef): StoreData => storeWith({ settings: { ...DEFAULT_SETTINGS, display: { ...DEFAULT_SETTINGS.display, model } } });

const modelsView = (patch: Partial<LocalPanelView["models"]> = {}): LocalPanelView["models"] => ({
  catalog: CATALOG,
  active: null,
  reloading: false,
  ...patch,
});

const modelSelectOf = (host: ParentNode): HTMLSelectElement | null => mark<HTMLSelectElement>(host, UI_MARKS.modelSelect);

const optionsOf = (host: ParentNode) =>
  Array.from(modelSelectOf(host)?.options ?? [], (option) => ({
    text: option.textContent,
    value: option.value,
    disabled: option.disabled,
    selected: option.selected,
  }));

describe("設定のパネル: モデルと衣装", () => {
  it("th-panel-model-options: 選択の項目は一覧の並びで、ユーザーのモデルは（追加）付き、invalid は押せず理由付き", () => {
    const { host } = mount("settings", { store: modelStore(DEFAULT_MODEL), models: modelsView() });
    const options = optionsOf(host);
    const optionTexts = options.map((option) => option.text);
    expect(optionTexts).toEqual(["Violet Gothic", "Mini Costume（追加）", "Broken Clip Cycle（追加）（切り抜きの指定が連なっています）"]);
    expect({
      values: options.map((option) => option.value),
      disabled: options.map((option) => option.disabled),
      selected: options.map((option) => option.selected),
    }).toEqual({
      values: ["builtin:violet-gothic", "user:mini-costume", "user:broken-clip-cycle"],
      disabled: [false, false, true],
      selected: [true, false, false],
    });
    expect(optionTexts[1]).toBe(`${MINI_COSTUME_ENTRY.displayName}${UI_MESSAGES.modelUserSuffix}`);
    expect(optionTexts[2]?.endsWith(`（${MODEL_PROBLEM_MESSAGES["clip-chain"]}）`)).toBe(true);
  });

  it("th-panel-model-options: 選んだモデルが一覧に無いと、先頭に「見つからないモデル: id」の押せない項目を選んだ状態で置く", () => {
    const { host } = mount("settings", { store: modelStore({ source: "user", id: "gone-costume" }), models: modelsView() });
    const [missing, ...listed] = optionsOf(host);
    expect({ missing, listed: listed.map((option) => [option.value, option.selected]) }).toEqual({
      missing: { text: `${UI_MESSAGES.modelMissing}gone-costume`, value: "user:gone-costume", disabled: true, selected: true },
      listed: [
        ["builtin:violet-gothic", false],
        ["user:mini-costume", false],
        ["user:broken-clip-cycle", false],
      ],
    });
  });

  it("th-panel-model-options: 一覧を取れない間（catalog が null）は、既定のモデルだけを出す", () => {
    const { host } = mount("settings", { store: modelStore(DEFAULT_MODEL), models: modelsView({ catalog: null }) });
    expect(optionsOf(host)).toEqual([{ text: DEFAULT_MODEL.id, value: "builtin:violet-gothic", disabled: false, selected: true }]);
  });

  it("th-panel-model-status: problem が null なら「表示中: 名前」、null でなければ既定で表示している旨と理由を出す。起動中（active が null）は空", () => {
    const statusOf = (active: ActiveModel | null): string | null =>
      textOf(mount("settings", { store: modelStore(MINI_COSTUME), models: modelsView({ active }) }).host, UI_MARKS.modelStatus);
    const active: ActiveModel = { entry: MINI_COSTUME_ENTRY, requested: MINI_COSTUME, problem: null };
    const fallback: ActiveModel = { entry: VIOLET_ENTRY, requested: MINI_COSTUME, problem: "model-not-found" };
    expect([statusOf(active), statusOf(fallback)]).toEqual([
      "表示中: Mini Costume",
      "選んだモデルを読み込めないため、既定のモデルで表示しています: モデルが見つかりません",
    ]);
    expect(statusOf(null)).toBe("");
  });

  it("th-panel-model-actions: 項目を選ぶと selectModel に source と id が渡り、再読込とフォルダを開くが各 1 回呼ばれ、再読込中は再読込を押せない。案内に説明とフォルダのパスが出る", () => {
    const { host, selectModel, reloadModels, openModelFolder } = mount("settings", {
      store: modelStore(DEFAULT_MODEL),
      models: modelsView(),
    });
    fill(modelSelectOf(host), "user:mini-costume");
    mark<HTMLButtonElement>(host, UI_MARKS.modelReload)?.click();
    mark<HTMLButtonElement>(host, UI_MARKS.modelFolderOpen)?.click();
    const selected = selectModel.mock.calls[0]?.[0];
    const reloads = reloadModels.mock.calls.length;
    const opens = openModelFolder.mock.calls.length;

    const reloading = mount("settings", { store: modelStore(DEFAULT_MODEL), models: modelsView({ reloading: true }) });
    const reloadWhileReloading = mark<HTMLButtonElement>(reloading.host, UI_MARKS.modelReload);
    const reloadDisabledWhileReloading = reloadWhileReloading?.disabled;
    reloadWhileReloading?.click();

    expect([selected, reloads, opens, reloadDisabledWhileReloading]).toEqual([{ source: "user", id: "mini-costume" }, 1, 1, true]);
    expect({
      selectCalls: selectModel.mock.calls.length,
      reloadCallsWhileReloading: reloading.reloadModels.mock.calls.length,
      idleReloadDisabled: mark<HTMLButtonElement>(host, UI_MARKS.modelReload)?.disabled,
      folder: [textOf(host, UI_MARKS.modelFolder)?.includes(UI_MESSAGES.modelFolderGuide), textOf(host, UI_MARKS.modelFolder)?.includes(CATALOG.userDir)],
      reloadLabel: textOf(host, UI_MARKS.modelReload),
      openLabel: textOf(host, UI_MARKS.modelFolderOpen),
    }).toEqual({
      selectCalls: 1,
      reloadCallsWhileReloading: 0,
      idleReloadDisabled: false,
      folder: [true, true],
      reloadLabel: UI_MESSAGES.modelReload,
      openLabel: UI_MESSAGES.modelFolderOpen,
    });
  });

  it("th-panel-model-actions: 一覧を取れない間（catalog が null）は、案内の文だけでフォルダのパスは出ない。文字は HTML として解釈しない", () => {
    const withoutCatalog = mount("settings", { models: modelsView({ catalog: null }) });
    const markup = "<img src=x onerror=alert(1)>";
    const hostile: ModelCatalog = { entries: [modelEntry(DEFAULT_MODEL, markup)], userDir: markup };
    const withMarkup = mount("settings", { models: modelsView({ catalog: hostile }) });
    expect({
      guideOnly: textOf(withoutCatalog.host, UI_MARKS.modelFolder),
      images: withMarkup.host.querySelectorAll("img").length,
      folderText: textOf(withMarkup.host, UI_MARKS.modelFolder),
      optionText: optionsOf(withMarkup.host)[0]?.text,
    }).toEqual({
      guideOnly: UI_MESSAGES.modelFolderGuide,
      images: 0,
      folderText: `${UI_MESSAGES.modelFolderGuide}${markup}`,
      optionText: markup,
    });
  });

  it("th-panel-model-form: model-select は表示のタブの中で画角の label の次の要素に在り、name を持たない。再読込とフォルダを開くは type=button で、保存する display.model は描いた時点の値のまま", () => {
    const store = modelStore(MINI_COSTUME);
    const { host, mutations } = mount("settings", { store, models: modelsView() });
    const framingSelect = host.querySelector<HTMLSelectElement>('select[name="framing"]');
    const modelSelect = modelSelectOf(host);
    const reloadButton = mark<HTMLButtonElement>(host, UI_MARKS.modelReload);
    const openButton = mark<HTMLButtonElement>(host, UI_MARKS.modelFolderOpen);
    const displayFieldset = framingSelect?.closest('[role="tabpanel"]') === tabpanelOf(host, "display") ? tabpanelOf(host, "display") : null;
    const settingsForm = host.querySelector<HTMLFormElement>(".settings-form");
    const framingLabel = framingSelect?.closest("label");
    const modelMarks = [UI_MARKS.modelStatus, UI_MARKS.modelReload, UI_MARKS.modelFolder, UI_MARKS.modelFolderOpen];

    fill(modelSelect, "builtin:violet-gothic");
    reloadButton?.click();
    openButton?.click();
    const savesBeforeSave = settingsUpdates(mutations).length;
    control(host, "save")?.click();
    const savedSettings = settingsUpdates(mutations)[0];

    expect([
      framingLabel?.nextElementSibling?.contains(modelSelect) ?? false,
      displayFieldset?.contains(modelSelect) ?? false,
      modelSelect?.hasAttribute("name") ?? true,
      reloadButton?.type,
      savedSettings?.display.model,
    ]).toEqual([true, true, false, "button", store.settings.display.model]);
    expect({
      openType: openButton?.type,
      inFramingLabel: framingLabel?.contains(modelSelect) ?? true,
      inSettingsForm: settingsForm?.contains(modelSelect) ?? false,
      marksInDisplay: modelMarks.map((name) => displayFieldset?.contains(mark(host, name)) ?? false),
      savesBeforeSave,
    }).toEqual({
      openType: "button",
      inFramingLabel: false,
      inSettingsForm: true,
      marksInDisplay: [true, true, true, true],
      savesBeforeSave: 0,
    });
  });
});
