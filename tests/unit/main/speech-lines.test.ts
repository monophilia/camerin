import { describe, expect, it } from "vitest";
import { EMPTY_STORE, FIXED_LINES, ORCA_LINES, PANEL_IDS, TAP_ROTATION } from "../../../src/contract/types";
import type {
  ItemStatus,
  LineContext,
  NewsItem,
  OrcaItem,
  OrcaNotice,
  ScheduleItem,
  StoreData,
  TodoItem,
  WeatherView,
} from "../../../src/contract/types";
import { resolveLine } from "../../../src/main/services/speech-lines";

const AT = "2026-12-15T09:00:00+09:00";

const scheduleItem = (id: string, done: boolean): ScheduleItem => ({
  id,
  date: "2026-12-15",
  time: "09:00",
  title: "歯医者",
  category: "私用",
  done,
});

const orcaItem = (number: number, status: ItemStatus): OrcaItem => ({
  number,
  title: "実装",
  description: "説明",
  doneMeans: "テストが通る",
  status,
  chatId: null,
  updatedAt: AT,
});

const todoItem = (id: string, done: boolean): TodoItem => ({
  id,
  title: "牛乳を買う",
  memo: "",
  done,
  createdAt: AT,
  sentAt: null,
});

const newsItem = (reactionText: string | null): NewsItem => ({
  id: "a",
  source: "injected",
  title: "新機能",
  summary: null,
  url: null,
  tag: "tech",
  publishedAt: AT,
  reactionText,
});

const errorNotice: OrcaNotice = {
  id: "n1",
  kind: "error",
  title: "ビルド",
  body: null,
  itemNumber: null,
  createdAt: AT,
  read: false,
};

const baseStore: StoreData = {
  ...EMPTY_STORE,
  schedule: [scheduleItem("s1", false), scheduleItem("s2", false), scheduleItem("s3", true)],
  news: [newsItem(null)],
  orca: { ...EMPTY_STORE.orca, items: [orcaItem(1, "needs-you"), orcaItem(2, "in-progress")] },
};

const weather: WeatherView = {
  city: "東京",
  condition: "晴れ",
  icon: "mostly-clear",
  tempC: 18,
  humidityPct: 40,
  hourly: [],
  fetchedAt: AT,
};

const contextWith = (overrides: Partial<LineContext>): LineContext => ({
  hour: 8,
  store: baseStore,
  weather,
  tapIndex: 0,
  link: "connected",
  ...overrides,
});

const at = (hour: number): LineContext => contextWith({ hour });
const withTapIndex = (tapIndex: number): LineContext => contextWith({ tapIndex });
const connectedAt = (tapIndex: number): LineContext => contextWith({ tapIndex, link: "connected" });
const disconnectedAt = (tapIndex: number): LineContext => contextWith({ tapIndex, link: "disconnected" });
const withoutWeather = contextWith({ weather: null });
const withErrorNotice = contextWith({
  store: { ...baseStore, orca: { ...baseStore.orca, notices: [errorNotice] } },
});
const withReaction = contextWith({ store: { ...baseStore, news: [newsItem("すごいですね")] } });
const withTodos = contextWith({ store: { ...baseStore, todos: [todoItem("t1", false), todoItem("t2", true), todoItem("t3", false)] } });

describe("speech-lines", () => {
  it("ts-speech-greeting: 挨拶は時刻の定型セリフで、origin は fixed", () => {
    expect(resolveLine({ kind: "greeting" }, at(8))).toEqual({
      text: FIXED_LINES["greet-morning"].text,
      expression: "happy",
      origin: "fixed",
      fixedLineId: "greet-morning",
    });
  });

  it("ts-speech-tap-rotation: タップは順番に進み、2 番目は件数のテンプレート", () => {
    expect(resolveLine({ kind: "tap" }, withTapIndex(1)).text).toBe("未完了の予定は2件、確認待ちは1件です。");
  });

  it("tm-lines-weather-open: weather-open は、天気が在れば都市名・状態・気温を差し込んだセリフ、無ければ取得できない旨のセリフ", () => {
    const withWeather = resolveLine({ kind: "weather-open" }, at(8));
    const withoutWeatherLine = resolveLine({ kind: "weather-open" }, withoutWeather);

    expect([withWeather, withoutWeatherLine]).toEqual([
      expect.objectContaining({ text: "東京は晴れ、気温は18度です。", origin: "template" }),
      expect.objectContaining({ fixedLineId: "weather-unavailable", origin: "fixed" }),
    ]);
  });

  it("tm-lines-panels: 定型セリフを持つパネルは、開くとそのパネルの定型セリフになり、schedule は件数を差し込んだセリフになる", () => {
    const fixedPanels = PANEL_IDS.filter((panel) => panel !== "schedule" && panel !== "todo");
    const ctx = at(8);

    expect(fixedPanels.map((panel) => resolveLine({ kind: "panel-open", panel }, ctx).fixedLineId)).toEqual(
      fixedPanels.map((panel) => `open-${panel}`),
    );
    expect(resolveLine({ kind: "panel-open", panel: "schedule" }, ctx).text).toBe(
      "今日の予定は2件あります。チェックで完了にできます。",
    );
  });

  it("tm-lines-open-panels: panel-open の chat は open-chat、todo は open-todo で、open-todo は完了していない Todo の件数を差し込む。未接続でも open-todo を返す", () => {
    const chat = resolveLine({ kind: "panel-open", panel: "chat" }, at(8));
    const todo = resolveLine({ kind: "panel-open", panel: "todo" }, withTodos);
    const todoDisconnected = resolveLine({ kind: "panel-open", panel: "todo" }, contextWith({ store: withTodos.store, link: "disconnected" }));

    expect([chat.fixedLineId, todo.text]).toEqual(["open-chat", "やることは残り2件です。"]);
    expect([todoDisconnected.text, todo.origin, ORCA_LINES.includes("open-todo")]).toEqual([todo.text, "template", false]);
  });

  it("tm-lines-open-panels: PANEL_IDS のすべてのパネルに、開いた時のセリフがある", () => {
    const lines = PANEL_IDS.map((panel) => resolveLine({ kind: "panel-open", panel }, withTodos).text);

    expect(lines.filter((text) => text === undefined || text === "")).toEqual([]);
  });

  it("tm-lines-voice-test: 試し聞きは、決まった文の template のセリフで、表情は happy", () => {
    expect(resolveLine({ kind: "voice-test" }, at(8))).toEqual({
      text: "音声のテストです。ちゃんと聞こえていますか？",
      expression: "happy",
      origin: "template",
      fixedLineId: null,
    });
  });

  it("ts-speech-notice: 通知は種類のテンプレートに題を差し込む", () => {
    expect(resolveLine({ kind: "notice", noticeId: "n1" }, withErrorNotice).text).toBe(
      "「ビルド」でエラーが起きました。",
    );
  });

  it("ts-speech-news-injected: 反応の文面を持つニュースはその文面で、origin は injected", () => {
    expect(resolveLine({ kind: "news-reaction", newsId: "a" }, withReaction)).toEqual(
      expect.objectContaining({ text: "すごいですね", origin: "injected" }),
    );
  });

  it("ts-speech-tap-disconnected: 未接続の間のタップの順番送りは、確認待ちの件数の報告を除いた並びを回す", () => {
    expect([
      resolveLine({ kind: "tap" }, connectedAt(1)).text,
      resolveLine({ kind: "tap" }, disconnectedAt(1)).fixedLineId,
    ]).toEqual(["未完了の予定は2件、確認待ちは1件です。", "tap-2"]);
  });

  it("ts-speech-tap-rotation-disconnected: 未接続の間のタップは、件数の報告を除いた並びを順に回し、同じセリフが続かない", () => {
    const rest = TAP_ROTATION.filter((id) => !ORCA_LINES.includes(id));
    const cycle = rest.map((_, tapIndex) => resolveLine({ kind: "tap" }, disconnectedAt(tapIndex)).fixedLineId);
    const twoCycles = [...rest, ...rest].map(
      (_, tapIndex) => resolveLine({ kind: "tap" }, disconnectedAt(tapIndex)).fixedLineId,
    );

    expect(cycle).toEqual(TAP_ROTATION.filter((id) => !ORCA_LINES.includes(id)));
    expect(twoCycles.slice(1).map((id, i) => id === twoCycles[i])).not.toContain(true);
  });
});
