import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SETTINGS,
  EMPTY_STORE,
  FIELD_CHAR_LIMITS,
  IRODORI_MODEL,
  NEWS_FEED,
  PANEL_IDS,
  POSTAL,
  STORE_LIMITS,
  TTS_FAILURE_MESSAGES,
  TTS_PHASE_MESSAGES,
  UI_ATTRIBUTE,
  UI_MARKS,
  UI_MESSAGES,
} from "../../../src/contract/types";
import type {
  McpInfo,
  NewsItem,
  OrcaSendTodoRequest,
  PanelId,
  PlaceCandidate,
  RawFeed,
  ScheduleItem,
  SpeechTrigger,
  StoreData,
  StoreMutation,
  TodoItem,
  TtsInstallStatus,
} from "../../../src/contract/types";
import { refreshTtsInstall, renderLocalPanel } from "../../../src/renderer/hud/panels-local";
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

const ABSENT: TtsInstallStatus = { phase: "absent", receivedBytes: 0, totalBytes: 0, failure: null };

const installStatus = (patch: Partial<TtsInstallStatus>): TtsInstallStatus => ({ ...ABSENT, ...patch });

const mount = (panel: PanelId, patch: Partial<LocalPanelView> = {}, override: Partial<LocalPanelActions> = {}) => {
  const mutations: StoreMutation[] = [];
  const speeches: SpeechTrigger[] = [];
  const copied: string[] = [];
  const sentTodos: OrcaSendTodoRequest[] = [];
  const hideWindow = vi.fn();
  const ttsInstallStart = vi.fn();
  const ttsInstallCancel = vi.fn();
  const ttsInstallRemove = vi.fn();
  const setTtsConsent = vi.fn();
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
    lookupPostal: async () => ({ ok: false, code: "postal-network" }),
    ttsInstallStart,
    ttsInstallCancel,
    ttsInstallRemove,
    setTtsConsent,
    ...override,
  };
  const view: LocalPanelView = {
    store: EMPTY_STORE,
    now: NOW,
    mcp: MCP_INFO,
    link: "connected",
    ttsInstall: ABSENT,
    ttsConsent: false,
    ...patch,
  };
  const host = document.createElement("div");
  host.append(...renderLocalPanel(panel, view, actions));
  document.body.replaceChildren(host);
  return { host, actions, mutations, speeches, copied, sentTodos, hideWindow, ttsInstallStart, ttsInstallCancel, ttsInstallRemove, setTtsConsent };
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
  it("th-panels-removed: ローカルのパネルは 予定・ニュース・設定・Todo の 4 つで、tasks・notices・chat は空。設定に天気の緯度と経度の入力は無い", () => {
    const ids = PANEL_IDS.filter((panel) => mount(panel).host.childElementCount > 0);
    const { host } = mount("settings");
    const weatherFields = Array.from(host.querySelectorAll('[name^="weather-"]'), (field) => field.getAttribute("name"));
    expect({ ids, weatherFields }).toEqual({
      ids: ["schedule", "news", "settings", "todo"],
      weatherFields: [],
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

describe("設定のパネル: 天気の地点", () => {
  it("th-place-prefecture: 都道府県のプルダウンは 先頭 + 47 件で、北海道を選ぶと緯度 43.0642・経度 141.3469・都市名 北海道 で設定を保存する。緯度と経度の入力は無い", () => {
    const { host, mutations } = mount("settings", { store: SEARCH_STORE });
    const select = mark<HTMLSelectElement>(host, UI_MARKS.prefectureSelect);
    fill(select, optionNamed(select, "北海道")?.value ?? "missing");
    const saved = settingsUpdates(mutations)[0];
    expect({
      options: select?.options.length,
      saved: saved?.weather,
      latInput: control(host, "weather-latitude"),
      lonInput: control(host, "weather-longitude"),
      unnamed: select?.hasAttribute("name"),
    }).toEqual({
      options: 48,
      saved: { latitude: 43.0642, longitude: 141.3469, cityLabel: "北海道" },
      latInput: null,
      lonInput: null,
      unnamed: false,
    });
    expect({ ...saved, weather: DEFAULT_SETTINGS.weather }).toEqual(DEFAULT_SETTINGS);
  });

  it("th-place-selected: 設定の座標が PREFECTURES と一致すればその都道府県が選ばれ、一致しなければ先頭（都道府県を選ぶ）。先頭を選んでも保存しない", () => {
    const matched = selectedName(mount("settings", { store: weatherStore({ latitude: 43.0642, longitude: 141.3469, cityLabel: "札幌" }) }).host);
    const afterPostal = mount("settings", { store: weatherStore({ latitude: 35.69, longitude: 139.75, cityLabel: "千代田区千代田" }) });
    const unmatched = selectedName(afterPostal.host);
    const none = mount("settings", { store: weatherStore({ latitude: 43.0642, longitude: 141.3469, cityLabel: "札幌" }) });
    fill(mark<HTMLSelectElement>(none.host, UI_MARKS.prefectureSelect), "");
    const savesOnNone = settingsUpdates(none.mutations).length;
    expect([matched, unmatched, savesOnNone]).toEqual(["北海道", PREFECTURE_NONE, 0]);
  });

  it("th-place-postal: 郵便番号の検索で、候補が 1 件ならその地点で保存し、2 件なら候補のボタンを出して、選んだ地点で保存する", async () => {
    const single = mount(
      "settings",
      { store: SEARCH_STORE },
      { lookupPostal: async () => ({ ok: true, value: [candidate("東京都", "千代田区千代田", 35.69, 139.75)] }) },
    );
    await searchPostal(single.host, "１００－０００１");
    const savedSingle = settingsUpdates(single.mutations);

    const lookupPostal = vi.fn(async () => ({
      ok: true as const,
      value: [candidate("京都府", "木津川市", 34.74, 135.85), candidate("奈良県", "奈良市", 34.7, 135.8)],
    }));
    const multi = mount("settings", { store: SEARCH_STORE }, { lookupPostal });
    await searchPostal(multi.host, "6190001");
    const buttons = Array.from(multi.host.querySelectorAll<HTMLButtonElement>(`[${UI_ATTRIBUTE}="${UI_MARKS.postalCandidates}"] button`));
    const savesBeforePick = settingsUpdates(multi.mutations).length;
    buttons[1]?.click();
    const savedPicked = settingsUpdates(multi.mutations);
    expect({
      single: savedSingle[0]?.weather.cityLabel,
      buttons: buttons.map((button) => button.textContent),
      picked: savedPicked[0]?.weather,
    }).toEqual({
      single: "千代田区千代田",
      buttons: ["京都府木津川市", "奈良県奈良市"],
      picked: { latitude: 34.7, longitude: 135.8, cityLabel: "奈良市" },
    });
    expect({ requests: lookupPostal.mock.calls, savesBeforePick, singleSaves: savedSingle.length, pickedSaves: savedPicked.length }).toEqual({
      requests: [[{ postal: "6190001" }]],
      savesBeforePick: 0,
      singleSaves: 1,
      pickedSaves: 1,
    });
  });

  it("th-place-postal: 検索中は文を出して検索のボタンを押せなくし、結果が返ると押せる", async () => {
    const release: { current: () => void } = { current: () => undefined };
    const pending = new Promise<{ ok: false; code: "postal-not-found" }>((resolve) => {
      release.current = () => resolve({ ok: false, code: "postal-not-found" });
    });
    const { host, mutations } = mount("settings", { store: SEARCH_STORE }, { lookupPostal: () => pending });
    fill(mark<HTMLInputElement>(host, UI_MARKS.postalInput), "1000001");
    const search = mark<HTMLButtonElement>(host, UI_MARKS.postalSearch);
    search?.click();
    const during = { status: textOf(host, UI_MARKS.postalStatus), disabled: search?.disabled };
    release.current();
    await settle();
    expect({ during, after: search?.disabled, saves: settingsUpdates(mutations).length }).toEqual({
      during: { status: UI_MESSAGES.postalSearching, disabled: true },
      after: false,
      saves: 0,
    });
  });

  it("th-place-postal-errors: postal-invalid・postal-not-found・postal-network は、それぞれの文を出して設定を変えない。出典の文は常に在る", async () => {
    const run = async (input: string, code: "postal-invalid" | "postal-not-found" | "postal-network") => {
      const lookupPostal = vi.fn(async () => ({ ok: false as const, code }));
      const { host, mutations } = mount("settings", { store: SEARCH_STORE }, { lookupPostal });
      await searchPostal(host, input);
      return {
        message: textOf(host, UI_MARKS.postalStatus),
        saves: settingsUpdates(mutations).length,
        credit: textOf(host, UI_MARKS.postalCredit),
        lookups: lookupPostal.mock.calls.length,
      };
    };
    const invalid = await run("12", "postal-invalid");
    const notFound = await run("1000001", "postal-not-found");
    const network = await run("1000001", "postal-network");
    const results = [invalid, notFound, network];
    expect({
      messages: results.map((result) => result.message),
      saves: results.map((result) => result.saves),
      credits: results.map((result) => result.credit),
    }).toEqual({
      messages: [UI_MESSAGES.postalInvalid, UI_MESSAGES.postalNotFound, UI_MESSAGES.postalFailed],
      saves: [0, 0, 0],
      credits: [POSTAL.credit, POSTAL.credit, POSTAL.credit],
    });
    expect(invalid.lookups).toBe(0);
  });

  it.each(["postal-timeout", "postal-too-large", "postal-bad-response", "ipc-invalid-payload"] as const)(
    "th-place-postal-errors: %s は検索できなかった旨の文を出し、設定を変えない",
    async (code) => {
      const { host, mutations } = mount("settings", { store: SEARCH_STORE }, { lookupPostal: async () => ({ ok: false, code }) });
      await searchPostal(host, "1000001");
      expect([textOf(host, UI_MARKS.postalStatus), settingsUpdates(mutations).length]).toEqual([UI_MESSAGES.postalFailed, 0]);
    },
  );

  it("th-place-postal-errors: 検索が例外で終わっても、検索中の表示は終わり、検索のボタンを押せる", async () => {
    const lookupPostal = vi.fn(async () => {
      throw new Error("ipc down");
    });
    const { host } = mount("settings", { store: SEARCH_STORE }, { lookupPostal });
    await searchPostal(host, "1000001");
    expect([textOf(host, UI_MARKS.postalStatus), mark<HTMLButtonElement>(host, UI_MARKS.postalSearch)?.disabled]).toEqual([
      UI_MESSAGES.postalFailed,
      false,
    ]);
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

  it("th-voice-install-ui: 導入の欄は設定の保存の form の外に在り、同意のチェックに name は無く、どの描き直しの後も取得のボタンの disabled は同意の状態と一致する", () => {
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
      outsideForms: section?.closest("form") === null && section?.isConnected === true,
      consentName: consentOf()?.hasAttribute("name"),
      initial,
      afterFailedWithoutConsent,
      afterFailedWithConsent,
      afterUncheck,
    }).toEqual({
      outsideForms: true,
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
