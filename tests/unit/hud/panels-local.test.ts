import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SETTINGS,
  EMPTY_STORE,
  FIELD_CHAR_LIMITS,
  NEWS_FEED,
  PANEL_IDS,
  STORE_LIMITS,
  UI_ATTRIBUTE,
  UI_MARKS,
  UI_MESSAGES,
} from "../../../src/contract/types";
import type {
  McpInfo,
  NewsItem,
  OrcaSendTodoRequest,
  PanelId,
  RawFeed,
  ScheduleItem,
  SpeechTrigger,
  StoreData,
  StoreMutation,
  TodoItem,
} from "../../../src/contract/types";
import { renderLocalPanel } from "../../../src/renderer/hud/panels-local";
import type { LocalPanelActions, LocalPanelView } from "../../../src/renderer/hud/panels-local";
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

const mount = (panel: PanelId, patch: Partial<LocalPanelView> = {}, override: Partial<LocalPanelActions> = {}) => {
  const mutations: StoreMutation[] = [];
  const speeches: SpeechTrigger[] = [];
  const copied: string[] = [];
  const sentTodos: OrcaSendTodoRequest[] = [];
  const hideWindow = vi.fn();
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
    ...override,
  };
  const view: LocalPanelView = { store: EMPTY_STORE, now: NOW, mcp: MCP_INFO, link: "connected", ...patch };
  const host = document.createElement("div");
  host.append(...renderLocalPanel(panel, view, actions));
  document.body.replaceChildren(host);
  return { host, mutations, speeches, copied, sentTodos, hideWindow };
};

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
  it("項目を押すと、そのニュースへの反応のセリフを要求する", () => {
    const { host, speeches } = mount("news", { store: storeWith({ news: [newsItem("n1", "記事A")] }) });
    control(host, "news-item")?.click();
    expect(speeches).toEqual([{ kind: "news-reaction", newsId: "n1" }]);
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
  it("th-panels-removed: ローカルのパネルは 予定・ニュース・設定・Todo の 4 つで、tasks・notices・chat は空。設定に天気の地点の入力が在る", () => {
    const ids = PANEL_IDS.filter((panel) => mount(panel).host.childElementCount > 0);
    const { host } = mount("settings");
    const weatherFields = Array.from(host.querySelectorAll('[name^="weather-"]'), (field) => field.getAttribute("name"));
    expect({ ids, weatherFields }).toEqual({
      ids: ["schedule", "news", "settings", "todo"],
      weatherFields: ["weather-city", "weather-latitude", "weather-longitude"],
    });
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
    expect(sent?.display).toEqual({ framing: "chest" });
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
        mcp: { enabled: true, port: 47821 },
      }),
    );
    expect([saved?.news.feedUrls, saved?.orca.appPath]).toEqual([["https://example.com/feed.xml"], "/Applications/Orca2.app"]);
    expect(isStoreMutation(mutations[0])).toBe(true);
  });

  it("設定を保存しても、この画面に欄の無い voice.irodori と orca.botName は、保存データの値のまま渡る", () => {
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
      control(host, "weather-city")?.maxLength,
      control(host, "orca-app-path")?.maxLength,
      controls(host, "feed-url").map((input) => input.maxLength),
    ]).toEqual([
      FIELD_CHAR_LIMITS.enginePath,
      FIELD_CHAR_LIMITS.cityLabel,
      FIELD_CHAR_LIMITS.appPath,
      Array.from({ length: STORE_LIMITS.feedUrls }, () => FIELD_CHAR_LIMITS.feedUrls),
    ]);
  });
});
