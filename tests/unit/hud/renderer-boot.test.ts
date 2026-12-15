import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EMPTY_ORCA,
  EMPTY_STORE,
  FIXED_LINES,
  HUD_LAYOUT,
  LAUNCHER_ITEMS,
  ORCA_ONLY_UI,
  STAGE_STATE,
  UI_ATTRIBUTE,
  UI_MARKS,
  UI_MESSAGES,
  WEATHER,
} from "../../../src/contract/types";
import type {
  AudioPort,
  Expression,
  FeedFailure,
  FramingPreference,
  IpcFailure,
  McpInfo,
  NewsItem,
  OrcaChat,
  OrcaData,
  OrcaFailure,
  OrcaItem,
  OrcaLinkState,
  OrcaNotice,
  OrcaQuestion,
  PreloadApi,
  PresenceNotice,
  RenderLoad,
  Result,
  SpeechPayload,
  SpeechTrigger,
  StageBootFailure,
  StageFrame,
  StageHandles,
  StoreData,
  StoreFailure,
  StoreMutation,
  WeatherView,
} from "../../../src/contract/types";
import { bootRenderer } from "../../../src/renderer/app/main";
import { APP_DISPLAY_NAME } from "../../../src/shared/app-identity";
import { renderTemplate } from "../../../src/shared/lines";
import { createRng } from "../../../src/shared/rng";

const AT = "2026-12-15T09:00:00.000Z";
const NOW = new Date(2026, 11, 15, 9, 0);
const LINE_MS = 1000;
const STEP_MS = 100;
const TELL_MS = 5000;
const STACK_HEIGHT_PX = 180;

const AUTO: PresenceNotice = { mode: "auto", intent: "autonomous", onBattery: false };
const MANUAL: PresenceNotice = { mode: "manual", intent: "attentive", onBattery: false };
const HIDDEN: PresenceNotice = { mode: "hidden", intent: "attentive", onBattery: false };

const WEATHER_VIEW: WeatherView = {
  city: "東京",
  condition: "晴れ",
  icon: "clear",
  tempC: 12,
  humidityPct: 40,
  hourly: [],
  fetchedAt: NOW.toISOString(),
};

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>テスト新聞</title><item><title>見出し</title><link>https://example.com/a</link><pubDate>Tue, 15 Dec 2026 09:00:00 GMT</pubDate></item></channel></rss>`;

const orcaMarks: readonly string[] = ORCA_ONLY_UI;

const selectorOf = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

const marks = (): readonly string[] =>
  Array.from(document.querySelectorAll(`[${UI_ATTRIBUTE}]`), (element) => element.getAttribute(UI_ATTRIBUTE) ?? "");

const countOf = (mark: string): number => document.querySelectorAll(selectorOf(mark)).length;

const text = (mark: string): string | null => document.querySelector(selectorOf(mark))?.textContent ?? null;

const click = (mark: string): void => {
  document.querySelector<HTMLElement>(selectorOf(mark))?.click();
};

const expanded = (mark: string): boolean => document.querySelector(selectorOf(mark))?.getAttribute("aria-expanded") === "true";

const widgetCity = (): string | null => document.querySelector(`${selectorOf(UI_MARKS.weatherWidget)} .weather-city`)?.textContent ?? null;

const badgeText = (): string | null =>
  document.querySelector(`${selectorOf(UI_MARKS.launcherHandle)} ${selectorOf(UI_MARKS.badge)}`)?.textContent ?? null;

const field = (name: string): HTMLInputElement | null => document.querySelector<HTMLInputElement>(`[name="${name}"]`);

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const flush = (): Promise<void> => sleep(0);

const item = (number: number, title: string): OrcaItem => ({
  number,
  title,
  description: "",
  doneMeans: "",
  status: "needs-you",
  chatId: null,
  updatedAt: AT,
});

const question = (id: string, itemNumber: number | null): OrcaQuestion => ({
  id,
  itemNumber,
  text: "どれにしますか",
  options: [
    { label: "案A", detail: null },
    { label: "案B", detail: null },
  ],
  recommended: null,
  multi: false,
  allowFreeText: false,
  askedAt: AT,
  answered: false,
});

const notice = (id: string, read: boolean): OrcaNotice => ({ id, kind: "info", title: id, body: null, itemNumber: null, createdAt: AT, read });

const chat = (id: string, isHome: boolean): OrcaChat => ({ id, title: `チャット${id}`, state: "active", isHome, summary: null, lastActivityAt: AT });

const storeWith = (orca: Partial<OrcaData>, patch: Partial<StoreData> = {}): StoreData => ({
  ...EMPTY_STORE,
  ...patch,
  orca: { ...EMPTY_ORCA, ...orca },
});

const ORCA_STORE = storeWith({
  items: [item(1, "実装")],
  questions: [question("q1", 1)],
  tasks: [{ id: "t1", title: "ビルド", state: "running", itemNumber: null, agent: null, updatedAt: AT }],
  chats: [chat("c1", true)],
});

const withFraming = (store: StoreData, framing: FramingPreference): StoreData => ({
  ...store,
  settings: { ...store.settings, display: { framing } },
});

const withCity = (store: StoreData, cityLabel: string): StoreData => ({
  ...store,
  settings: { ...store.settings, weather: { ...store.settings.weather, cityLabel } },
});

const createStudio = () => {
  type Playback = { readonly text: string; readonly startedMs: number; stoppedMs: number | null };
  const texts: string[] = [];
  const playbacks: Playback[] = [];
  const clock = { nowMs: 0 };
  const payloadOf = (line: string, expression: Expression = "neutral"): SpeechPayload => {
    texts.push(line);
    return {
      utteranceId: `u-${texts.length}`,
      text: line,
      expression,
      origin: "injected",
      wav: new Uint8Array([texts.length - 1]),
      timeline: null,
      voiceStatus: "audio",
    };
  };
  const audio: AudioPort = {
    start: async (wav) => {
      const playback: Playback = { text: texts[wav[0] ?? -1] ?? "", startedMs: clock.nowMs, stoppedMs: null };
      playbacks.push(playback);
      return {
        durationSec: LINE_MS / 1000,
        read: () => ({ rms: 0.1, lowEnergy: 0, highEnergy: 0 }),
        stop: () => {
          playback.stoppedMs = clock.nowMs;
        },
      };
    },
  };
  return {
    audio,
    payloadOf,
    clock,
    audioStops: (): number => playbacks.filter((playback) => playback.stoppedMs !== null).length,
    startedTexts: (): readonly string[] => playbacks.map((playback) => playback.text),
    playedTexts: (): readonly string[] =>
      playbacks.map((playback) =>
        playback.stoppedMs !== null && playback.stoppedMs - playback.startedMs < LINE_MS ? `${playback.text}（中断）` : playback.text,
      ),
    finishedTexts: (): readonly string[] =>
      playbacks
        .filter((playback) => playback.stoppedMs !== null && playback.stoppedMs - playback.startedMs >= LINE_MS)
        .map((playback) => playback.text),
  };
};

const createStage = () => {
  const visibleCalls: boolean[] = [];
  const batteryCalls: boolean[] = [];
  const framings: FramingPreference[] = [];
  const insets: number[] = [];
  const pointers: (readonly [number, number])[] = [];
  const hit = { current: true };
  const frameRef: { current: ((dtMs: number) => StageFrame) | null } = { current: null };
  const handles: StageHandles = {
    rig: {
      setMouth: () => undefined,
      setExpression: () => undefined,
      setBlink: () => undefined,
      setPointer: (x, y) => {
        pointers.push([x, y]);
      },
    },
    isCharacterHit: () => hit.current,
    setVisible: (visible) => {
      visibleCalls.push(visible);
    },
    setOnBattery: (onBattery) => {
      batteryCalls.push(onBattery);
    },
    setFraming: (preference) => {
      framings.push(preference);
    },
    setBottomInset: (px) => {
      insets.push(px);
    },
    run: (frame) => {
      frameRef.current = frame;
    },
  };
  return { handles, visibleCalls, batteryCalls, framings, insets, pointers, hit, frameRef };
};

const createTimers = () => {
  type Timer = { readonly at: number; readonly run: () => void };
  const pending = new Map<number, Timer>();
  const clock = { nowMs: 0, nextHandle: 1 };
  const earliest = (limitMs: number) =>
    [...pending.entries()].filter(([, timer]) => timer.at <= limitMs).sort(([, a], [, b]) => a.at - b.at)[0];
  return {
    port: {
      set: (callback: () => void, ms: number): number => {
        const handle = clock.nextHandle;
        clock.nextHandle += 1;
        pending.set(handle, { at: clock.nowMs + ms, run: callback });
        return handle;
      },
      clear: (handle: number): void => {
        pending.delete(handle);
      },
    },
    size: (): number => pending.size,
    advance: async (ms: number): Promise<void> => {
      const limitMs = clock.nowMs + ms;
      for (let due = earliest(limitMs); due !== undefined; due = earliest(limitMs)) {
        pending.delete(due[0]);
        clock.nowMs = Math.max(clock.nowMs, due[1].at);
        due[1].run();
        await flush();
      }
      clock.nowMs = limitMs;
    },
  };
};

type ApiGates = { readonly snapshotGate?: Promise<void>; readonly weatherGate?: Promise<void> };

const createApi = (
  studio: ReturnType<typeof createStudio>,
  initial: { store: StoreData; presence: PresenceNotice; link: OrcaLinkState },
  gating: ApiGates,
) => {
  const requests: SpeechTrigger[] = [];
  const mutations: StoreMutation[] = [];
  const calls = { mcpInfo: 0 };
  const weather: { readonly calls: boolean[]; reply: Result<WeatherView, FeedFailure> } = {
    calls: [],
    reply: { ok: true, value: WEATHER_VIEW },
  };
  const gates = new Map<string, Promise<void>>();
  const latest = { current: initial.store };
  const mutateReply: { current: (mutation: StoreMutation) => Result<StoreData, StoreFailure | IpcFailure> } = {
    current: () => ({ ok: true, value: latest.current }),
  };
  const orcaOpenReply: { current: Result<true, OrcaFailure> } = { current: { ok: true, value: true } };
  const mcp: { current: McpInfo } = { current: { state: "disabled", url: "http://127.0.0.1:47821/mcp", token: "token-0" } };
  const listeners = {
    link: [] as ((state: OrcaLinkState) => void)[],
    presence: [] as ((notice: PresenceNotice) => void)[],
    store: [] as ((store: StoreData) => void)[],
    push: [] as ((payload: SpeechPayload) => void)[],
  };
  const lineOf = (trigger: SpeechTrigger): { readonly text: string; readonly expression: Expression } => {
    switch (trigger.kind) {
      case "greeting":
        return FIXED_LINES["greet-morning"];
      case "tap":
        return FIXED_LINES["tap-1"];
      case "weather-open":
        return { text: "open-weather", expression: "neutral" };
      case "request-created": {
        const title = latest.current.requests.find((request) => request.id === trigger.requestId)?.title ?? "";
        return { text: renderTemplate("request-created", { title }), expression: "happy" };
      }
      case "news-reaction":
        return { text: `news-${trigger.newsId}`, expression: "neutral" };
      default:
        return { text: trigger.kind, expression: "neutral" };
    }
  };
  const api: PreloadApi = {
    storeSnapshot: async () => {
      await gating.snapshotGate;
      return initial.store;
    },
    storeMutate: async (mutation) => {
      mutations.push(mutation);
      const reply = mutateReply.current(mutation);
      if (reply.ok) latest.current = reply.value;
      return reply;
    },
    speechRequest: async (trigger) => {
      requests.push(trigger);
      await gates.get(trigger.kind);
      const line = lineOf(trigger);
      return { ok: true, value: studio.payloadOf(line.text, line.expression) };
    },
    weatherGet: async (refresh) => {
      weather.calls.push(refresh);
      await gating.weatherGate;
      return weather.reply;
    },
    newsRaw: async () => ({ ok: true, value: [{ url: "https://example.com/feed", xml: RSS }] }),
    mcpInfo: async () => {
      calls.mcpInfo += 1;
      return mcp.current;
    },
    mcpRegenerateToken: async () => mcp.current,
    windowHide: vi.fn(async () => undefined),
    rendererReady: async () => ({ presence: initial.presence, link: initial.link }),
    orcaOpen: async () => orcaOpenReply.current,
    onLinkChanged: (listener) => {
      listeners.link.push(listener);
    },
    onPresenceChanged: (listener) => {
      listeners.presence.push(listener);
    },
    onStoreChanged: (listener) => {
      listeners.store.push(listener);
    },
    onSpeechPush: (listener) => {
      listeners.push.push(listener);
    },
  };
  const emit = {
    link: (state: OrcaLinkState): void => {
      for (const listener of listeners.link) listener(state);
    },
    presence: (notice: PresenceNotice): void => {
      for (const listener of listeners.presence) listener(notice);
    },
    store: (store: StoreData): void => {
      for (const listener of listeners.store) listener(store);
    },
    push: (payload: SpeechPayload): void => {
      for (const listener of listeners.push) listener(payload);
    },
  };
  return { api, requests, mutations, weather, calls, gates, mutateReply, orcaOpenReply, mcp, emit };
};

type StageResult = Result<StageHandles, StageBootFailure>;

type BootOptions = ApiGates & {
  readonly store?: StoreData;
  readonly presence?: PresenceNotice;
  readonly link?: OrcaLinkState;
  readonly stage?: StageResult;
  readonly stageGate?: Promise<void>;
  readonly bootStage?: () => Promise<StageResult>;
};

const launch = (options: BootOptions = {}) => {
  const studio = createStudio();
  const stage = createStage();
  const api = createApi(
    studio,
    { store: options.store ?? EMPTY_STORE, presence: options.presence ?? AUTO, link: options.link ?? "disconnected" },
    options,
  );
  const timers = createTimers();
  const canvas = document.createElement("canvas");
  canvas.setAttribute(UI_ATTRIBUTE, UI_MARKS.canvas);
  const hudRoot = document.createElement("div");
  document.body.replaceChildren(canvas, hudRoot);
  const bootStage =
    options.bootStage ??
    (async (): Promise<StageResult> => {
      await options.stageGate;
      return options.stage ?? { ok: true, value: stage.handles };
    });
  const booted = bootRenderer({
    api: api.api,
    canvas,
    hudRoot,
    audio: studio.audio,
    rng: createRng(7),
    clock: () => NOW,
    timers: timers.port,
    bootStage,
  });
  return { studio, stage, api, timers, canvas, hudRoot, booted };
};

const driverOf = (harness: ReturnType<typeof launch>) => {
  const loads: RenderLoad[] = [];
  const advance = async (ms: number): Promise<void> => {
    for (const _ of Array.from({ length: Math.ceil(ms / STEP_MS) })) {
      harness.studio.clock.nowMs += STEP_MS;
      const frame = harness.stage.frameRef.current?.(STEP_MS);
      if (frame !== undefined) loads.push(frame.load);
      await flush();
    }
  };
  const clickCanvas = (): void => {
    harness.canvas.dispatchEvent(new MouseEvent("click", { clientX: 40, clientY: 40, bubbles: true }));
  };
  return { advance, clickCanvas, loads };
};

const boot = async (options: BootOptions = {}) => {
  const harness = launch(options);
  await harness.booted;
  await flush();
  return { ...harness, ...driverOf(harness) };
};

const gate = (): { readonly promise: Promise<void>; readonly open: () => void } => {
  const opener: { current: () => void } = { current: () => undefined };
  const promise = new Promise<void>((resolve) => {
    opener.current = resolve;
  });
  return { promise, open: () => opener.current() };
};

describe("renderer の組み立て: 表示名", () => {
  it("起動すると、document.title が表示名になる", async () => {
    await boot();
    expect(document.title).toBe(APP_DISPLAY_NAME);
  });

  it("index.html の title 要素には、表示名の文字列を書かない", () => {
    const html = readFileSync(resolve(process.cwd(), "src/renderer/index.html"), "utf8");
    expect(/<title>([^<]*)<\/title>/.exec(html)?.[1]).toBe("");
  });
});

describe("renderer の組み立て: 起動の順序", () => {
  it("th-boot-order: 保存データを読み終えるまで、メニューのボタンは DOM に無く、読み終えてから出る", async () => {
    const snapshot = gate();
    const { booted } = launch({ snapshotGate: snapshot.promise });
    await flush();
    const handleBeforeSnapshot = countOf(UI_MARKS.launcherHandle);
    snapshot.open();
    await booted;
    expect([handleBeforeSnapshot, countOf(UI_MARKS.launcherHandle)]).toEqual([0, 1]);
  });

  it("th-boot-early-push: ステージの起動中に届いたセリフの push は、起動の後に再生される。接続の状態は rendererReady の値になる", async () => {
    const stageReady = gate();
    const harness = launch({ store: ORCA_STORE, link: "connected", presence: AUTO, stageGate: stageReady.promise });
    await flush();
    harness.api.emit.push(harness.studio.payloadOf("通知です"));
    harness.api.emit.link("disconnected");
    harness.api.emit.presence(HIDDEN);
    stageReady.open();
    await harness.booted;
    await driverOf(harness).advance(TELL_MS);
    const orcaItems = marks().filter((mark) => ["launcher:tasks", "launcher:requests", "launcher:notices"].includes(mark)).length;
    expect({ bubble: text(UI_MARKS.bubble), orcaItems }).toEqual({ bubble: "通知です", orcaItems: 3 });
  });

  it.each<StageBootFailure>(["render-backend-unsupported", "asset-load-failed"])(
    "th-boot-stage-failed: ステージの起動が %s で失敗しても、吹き出しに失敗の文言を出し、描画先に failed を付け、メニューと天気は使える",
    async (code) => {
      const { canvas } = await boot({ stage: { ok: false, code } });
      expect({
        bubble: text(UI_MARKS.bubble),
        state: canvas.getAttribute(STAGE_STATE.attribute),
        handle: countOf(UI_MARKS.launcherHandle),
        widget: countOf(UI_MARKS.weatherWidget),
      }).toEqual({ bubble: UI_MESSAGES.sceneFailed, state: STAGE_STATE.failed, handle: 1, widget: 1 });
    },
  );
});

describe("renderer の組み立て: HUD", () => {
  it("ts-boot-orca-hidden: 未接続の間は、item や質問が保存データに在っても、Orca の UI の目印を持つ要素が 1 つも無い", async () => {
    await boot({ store: ORCA_STORE, link: "disconnected" });
    expect(marks()).toContain("launcher-handle");
    expect(marks().filter((mark) => orcaMarks.includes(mark))).toEqual([]);
  });

  it("ts-boot-orca-shown: 接続中になると、ランチャーの Orca の 3 項目・item スタック・質問のカードが出る", async () => {
    const { api } = await boot({ store: ORCA_STORE, link: "disconnected" });
    api.emit.link("connected");
    expect(
      ["launcher:tasks", "launcher:requests", "launcher:notices", "item-stack", "question-card"].filter(
        (mark) => !marks().includes(mark),
      ),
    ).toEqual([]);
  });

  it("th-boot-orca-disconnect: タスクのパネルを開いたまま未接続になると、パネルが閉じ、Orca の UI が消える", async () => {
    const { api } = await boot({ store: ORCA_STORE, link: "connected" });
    click("launcher:tasks");
    await flush();
    expect(marks()).toContain("panel");
    api.emit.link("disconnected");
    expect([marks().includes("panel"), marks().filter((mark) => orcaMarks.includes(mark))]).toEqual([false, []]);
  });

  it("ts-boot-badge: 未読の通知が 2 件になると、ランチャーのボタンのバッジが 2 になる", async () => {
    const { api } = await boot({ link: "connected" });
    api.emit.store(storeWith({ notices: [notice("n1", false), notice("n2", false), notice("n3", true)] }));
    expect(badgeText()).toBe("2");
  });

  it("ts-boot-answer: 質問のカードで回答すると question.answer が main へ渡る", async () => {
    const { api } = await boot({ store: ORCA_STORE, link: "connected" });
    document.querySelector<HTMLElement>(`${selectorOf("question-card")} [name="option"]`)?.click();
    document.querySelector<HTMLElement>(`${selectorOf("question-card")} [name="answer"]`)?.click();
    expect(api.mutations).toEqual([{ op: "question.answer", questionId: "q1", selected: [0], freeText: null }]);
  });

  it("ts-boot-initial-manual: rendererReady が返した在席が既に manual の時も、挨拶のセリフを要求し、起動時の保存データが HUD に出る", async () => {
    const store: StoreData = {
      ...EMPTY_STORE,
      schedule: [
        { id: "s1", date: "2026-12-15", time: "10:00", title: "会議", category: "", done: false },
        { id: "s2", date: "2026-12-15", time: "11:00", title: "昼食", category: "", done: false },
      ],
    };
    const { api } = await boot({ store, presence: MANUAL });
    click("launcher:schedule");
    await flush();
    const scheduleCount = String(document.querySelectorAll(".schedule-row").length);
    expect([api.requests[0], scheduleCount]).toEqual([{ kind: "greeting" }, "2"]);
  });

  it("ランチャーで、開いているパネルと同じ項目をもう一度押すとパネルが閉じ、panel-open のセリフの要求は最初の 1 回だけになる", async () => {
    const { api } = await boot({ store: ORCA_STORE, link: "connected" });
    click("launcher:tasks");
    await flush();
    const opened = marks().includes("panel");
    click("launcher:tasks");
    await flush();
    expect([
      opened,
      marks().includes("panel"),
      api.requests.filter((trigger) => trigger.kind === "panel-open").length,
    ]).toEqual([true, false, 1]);
  });

  it("ts-boot-panel: ニュースのパネルは取得した RSS を保存する", async () => {
    const { api } = await boot();
    click("launcher:news");
    await sleep(60);
    expect(api.mutations.map((mutation) => mutation.op)).toEqual(["news.ingest-rss"]);
  });

  it("th-boot-hide-window: 設定パネルの「お部屋を閉じる」は window:hide を呼ぶ", async () => {
    const { api } = await boot();
    click("launcher:settings");
    await sleep(20);
    click(UI_MARKS.windowHide);
    expect(api.api.windowHide).toHaveBeenCalledTimes(1);
  });
});

describe("renderer の組み立て: 天気", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("th-boot-weather-visible: 手動で表示した時に天気を取り、非表示になると取らない", async () => {
    const { api, timers } = await boot({ presence: HIDDEN });
    const callsAtBoot = api.weather.calls.length;
    api.emit.presence(MANUAL);
    await flush();
    const callsAfterManual = api.weather.calls.length;
    api.emit.presence(HIDDEN);
    await timers.advance(WEATHER.cacheMs * 2);
    expect([callsAtBoot, callsAfterManual, api.weather.calls.length, timers.size()]).toEqual([0, 1, 1, 0]);
  });

  it("th-boot-weather-settings: 保存データの天気の地点が変わると、天気を取り直してウィジェットの都市名が変わる", async () => {
    const { api } = await boot();
    const cityAtBoot = widgetCity();
    api.weather.reply = { ok: true, value: { ...WEATHER_VIEW, city: "大阪" } };
    api.emit.store(withCity(EMPTY_STORE, "大阪"));
    await flush();
    expect([cityAtBoot, widgetCity()]).toEqual(["東京", "大阪"]);
  });

  it("th-boot-weather-speech: 天気の詳細を開くと weather-open のセリフを 1 回要求し、取得中に開いた時は要求しない", async () => {
    const pending = gate();
    const { api } = await boot({ weatherGate: pending.promise });
    const spoken = (): readonly SpeechTrigger[] => api.requests.filter((trigger) => trigger.kind === "weather-open");
    click(UI_MARKS.weatherWidget);
    const triggersWhenLoading = [...spoken()];
    click(UI_MARKS.weatherWidget);
    pending.open();
    await flush();
    click(UI_MARKS.weatherWidget);
    expect([spoken(), triggersWhenLoading]).toEqual([[{ kind: "weather-open" }], []]);
  });

  it("th-boot-exclusive: メニューを開くと天気の詳細が閉じ、天気の詳細を開くとメニューが閉じ、パネルを開くと天気の詳細が閉じる", async () => {
    await boot();
    const panelTitle = (): string | null => document.querySelector(selectorOf(UI_MARKS.panel))?.getAttribute("aria-label") ?? null;
    click(UI_MARKS.weatherWidget);
    click(UI_MARKS.launcherHandle);
    const menuOpened = { menu: expanded(UI_MARKS.launcherHandle), popover: expanded(UI_MARKS.weatherWidget) };
    click(UI_MARKS.weatherWidget);
    const popoverOpened = { menu: expanded(UI_MARKS.launcherHandle), popover: expanded(UI_MARKS.weatherWidget) };
    click(UI_MARKS.launcherHandle);
    click("launcher:schedule");
    click(UI_MARKS.weatherWidget);
    const popoverBeforePanel = expanded(UI_MARKS.weatherWidget);
    await flush();
    expect([menuOpened, popoverOpened, popoverBeforePanel, { panel: panelTitle(), popover: expanded(UI_MARKS.weatherWidget) }]).toEqual([
      { menu: true, popover: false },
      { menu: false, popover: true },
      true,
      { panel: LAUNCHER_ITEMS.schedule.title, popover: false },
    ]);
  });
});

describe("renderer の組み立て: ステージとの配線", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("th-boot-fab-inset: item スタックの高さが変わると、--stack-inset に 高さ + 12px が入り、ステージの下端の空きにも渡る。外れると 0px に戻る", async () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element): DOMRect {
      return new DOMRect(0, 0, 0, this.getAttribute(UI_ATTRIBUTE) === "item-stack" ? STACK_HEIGHT_PX : 0);
    });
    const { api, stage, hudRoot } = await boot({ store: ORCA_STORE, link: "disconnected" });
    api.emit.link("connected");
    const insetWhenShown = hudRoot.style.getPropertyValue("--stack-inset");
    const stageInset = stage.insets.at(-1);
    api.emit.link("disconnected");
    expect([insetWhenShown, stageInset, hudRoot.style.getPropertyValue("--stack-inset")]).toEqual([
      `${STACK_HEIGHT_PX + HUD_LAYOUT.fab.stackGapPx}px`,
      STACK_HEIGHT_PX + HUD_LAYOUT.fab.stackGapPx,
      "0px",
    ]);
  });

  it("th-boot-framing: 起動時の保存データの画角（chest）が、ステージの起動の直後に渡り、その後の設定の変更も渡る", async () => {
    const store = withFraming(EMPTY_STORE, "chest");
    const { api, stage } = await boot({ store });
    const atBoot = stage.framings[0];
    api.emit.store(withFraming(store, "waist"));
    expect({ atBoot, afterChange: stage.framings }).toEqual({ atBoot: "chest", afterChange: ["chest", "waist"] });
  });

  it("th-boot-pointer: ポインタの位置が、描画先の左上を (-1, -1)、右下を (1, 1) としてステージへ渡る", async () => {
    const { canvas, stage } = await boot({ presence: AUTO });
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 50, 400, 200));
    for (const [clientX, clientY] of [
      [100, 50],
      [500, 250],
      [300, 150],
    ] as const) {
      window.dispatchEvent(new MouseEvent("pointermove", { clientX, clientY }));
    }
    expect(stage.pointers).toEqual([
      [-1, -1],
      [1, 1],
      [0, 0],
    ]);
  });

  it("th-boot-hidden: 非表示になると、ステージを見えなくし、待たせているセリフを捨てる", async () => {
    const { studio, api, stage, advance } = await boot({ presence: AUTO });
    api.emit.push(studio.payloadOf("一つ目"));
    api.emit.push(studio.payloadOf("二つ目"));
    api.emit.presence(HIDDEN);
    await advance(2000);
    expect({ visible: stage.visibleCalls, bubble: text(UI_MARKS.bubble) }).toEqual({ visible: [true, false], bubble: "" });
  });

  it("在席の通知の onBattery が、ステージの省電力の設定へ渡る", async () => {
    const { api, stage } = await boot({ presence: AUTO });
    api.emit.presence({ ...AUTO, onBattery: true });
    api.emit.presence({ ...AUTO, onBattery: false });
    expect(stage.batteryCalls).toEqual([false, true, false]);
  });
});

describe("renderer の組み立て: 行動とクリック", () => {
  it("ts-boot-click: キャラクターに当たるクリックの後、行動が進むと tap のセリフを要求する。当たらないクリックでは要求しない", async () => {
    const { stage, api, advance, clickCanvas } = await boot({ presence: MANUAL });
    stage.hit.current = false;
    clickCanvas();
    await advance(2000);
    const requestsAfterMiss = [...api.requests];
    stage.hit.current = true;
    clickCanvas();
    await advance(2000);
    const requestsAfterHit = [...api.requests];
    expect([
      requestsAfterHit.some((trigger) => trigger.kind === "tap"),
      requestsAfterMiss.some((trigger) => trigger.kind === "tap"),
    ]).toEqual([true, false]);
  });

  it("th-boot-click-tap: 手動で表示中に、正面のキャラクターをクリックすると tap のセリフを要求し、自動表示中のクリックでは要求しない", async () => {
    const { api, advance, clickCanvas } = await boot({ presence: AUTO });
    const taps = (): readonly string[] => api.requests.filter((trigger) => trigger.kind === "tap").map((trigger) => trigger.kind);
    clickCanvas();
    await advance(2000);
    const autoTriggers = taps();
    api.emit.presence(MANUAL);
    await advance(500);
    clickCanvas();
    await advance(2000);
    expect([taps(), autoTriggers]).toEqual([["tap"], []]);
  });

  it("手動表示のまま自律で歩いているキャラクターをクリックすると、正面に戻り着いた時に tap のセリフを要求する", async () => {
    const WALKING: PresenceNotice = { mode: "manual", intent: "autonomous", onBattery: false };
    const { stage, api, advance, clickCanvas } = await boot({ presence: WALKING });
    const taps = (): number => api.requests.filter((trigger) => trigger.kind === "tap").length;
    const stateNow = (): string | undefined => stage.frameRef.current?.(0).pose.state;
    await advance(12000);
    const stateBeforeClick = stateNow();
    clickCanvas();
    const tapsAtClick = taps();
    await advance(6000);
    expect([stateBeforeClick, tapsAtClick, stateNow(), taps()]).toEqual(["roam_walk", 0, "front", 1]);
  });
});

describe("renderer の組み立て: セリフの再生", () => {
  it("ts-boot-presence: 在席が manual になると挨拶のセリフを要求し、hidden になるとステージを止めて再生中の音声も止める", async () => {
    const { studio, stage, api, advance } = await boot({ presence: AUTO });
    api.emit.presence(MANUAL);
    await advance(300);
    api.emit.presence(HIDDEN);
    expect([api.requests[0], stage.visibleCalls.at(-1), studio.audioStops()]).toEqual([{ kind: "greeting" }, false, 1]);
  });

  it("ts-boot-push: main から続けて届いた 2 つのセリフは、1 つ目が終わってから 2 つ目が出る。どちらも最後まで出る", async () => {
    const { studio, api, advance } = await boot({ presence: AUTO });
    api.emit.push(studio.payloadOf("一つ目"));
    api.emit.push(studio.payloadOf("二つ目"));
    await advance(4000);
    expect(studio.finishedTexts()).toEqual(["一つ目", "二つ目"]);
  });

  it("ts-boot-greeting-order: manual になった時の挨拶と、同時に届いた知らせは、挨拶が終わってから知らせが出る", async () => {
    const { studio, api, advance } = await boot({ presence: AUTO });
    api.emit.presence(MANUAL);
    api.emit.push(studio.payloadOf("お知らせです"));
    await advance(4000);
    expect(studio.finishedTexts()).toEqual([FIXED_LINES["greet-morning"].text, "お知らせです"]);
  });

  it("ts-boot-tap-interrupt: 知らせの再生中にキャラクターをクリックすると、知らせを止めて呼びかけのセリフが出る", async () => {
    const { studio, api, advance, clickCanvas } = await boot({ presence: MANUAL });
    await advance(3000);
    api.emit.push(studio.payloadOf("お知らせです"));
    await advance(300);
    clickCanvas();
    await advance(4000);
    expect([studio.audioStops() > 0, text("bubble"), studio.finishedTexts().includes("お知らせです")]).toEqual([
      true,
      FIXED_LINES["tap-1"].text,
      false,
    ]);
  });

  it("ts-boot-queue-resume: 知らせが 2 件待っている時にクリックで割り込むと、呼びかけのセリフが終わってから、残りの知らせが続く", async () => {
    const { studio, api, advance, clickCanvas } = await boot({ presence: MANUAL });
    await advance(3000);
    api.emit.push(studio.payloadOf("一つ目"));
    api.emit.push(studio.payloadOf("二つ目"));
    await advance(300);
    clickCanvas();
    await advance(5000);
    expect(studio.finishedTexts().slice(-2)).toEqual([FIXED_LINES["tap-1"].text, "二つ目"]);
  });

  it("th-session-interrupt: weather-open のセリフは、再生中の push のセリフを止めて直ちに再生され、終わると待たせたセリフが続く", async () => {
    const { studio, api, advance } = await boot({ presence: AUTO });
    api.emit.push(studio.payloadOf("push-1"));
    api.emit.push(studio.payloadOf("push-2"));
    await advance(300);
    click(UI_MARKS.weatherWidget);
    await advance(5000);
    expect(studio.playedTexts()).toEqual(["push-1（中断）", "open-weather", "push-2"]);
  });
});

describe("renderer の組み立て: ステージが無い間のセリフ", () => {
  const FAILED: StageResult = { ok: false, code: "asset-load-failed" };

  const stubAnimationFrames = () => {
    const waiting: ((nowMs: number) => void)[] = [];
    const clock = { nowMs: 0 };
    vi.stubGlobal("requestAnimationFrame", (callback: (nowMs: number) => void): number => {
      waiting.push(callback);
      return waiting.length;
    });
    return {
      run: async (ms: number): Promise<void> => {
        for (const _ of Array.from({ length: Math.ceil(ms / STEP_MS) })) {
          clock.nowMs += STEP_MS;
          for (const callback of waiting.splice(0)) callback(clock.nowMs);
          await flush();
        }
      },
    };
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("ステージの起動に失敗しても、main から届いたセリフは、起動失敗の文言の後に吹き出しへ出る", async () => {
    const frames = stubAnimationFrames();
    const { studio, api } = await boot({ stage: FAILED, presence: AUTO });
    const failed = text("bubble");
    api.emit.push(studio.payloadOf("MCP からの発話"));
    await frames.run(2000);
    expect([failed, text("bubble")]).toEqual([UI_MESSAGES.sceneFailed, "MCP からの発話"]);
  });

  it("ステージの起動に失敗しても、手動表示の挨拶は吹き出しに出る", async () => {
    const frames = stubAnimationFrames();
    await boot({ stage: FAILED, presence: MANUAL });
    await frames.run(2000);
    expect(text("bubble")).toBe(FIXED_LINES["greet-morning"].text);
  });
});

describe("renderer の組み立て: ページの表示状態とセリフ", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const setVisibility = (state: "hidden" | "visible"): void => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
    document.dispatchEvent(new Event("visibilitychange"));
  };

  it("ページが非表示（最小化など）になると、再生中のセリフを止める。待っていたセリフは残り、表示に戻ると続きが流れる", async () => {
    const { studio, api, advance } = await boot({ presence: AUTO });
    api.emit.push(studio.payloadOf("一つ目"));
    api.emit.push(studio.payloadOf("二つ目"));
    await advance(300);
    setVisibility("hidden");
    await flush();
    const whileHidden = [studio.audioStops(), studio.finishedTexts()];
    setVisibility("visible");
    await advance(3000);
    expect([whileHidden, studio.finishedTexts()]).toEqual([[1, []], ["二つ目"]]);
  });

  it("ページが非表示の間に届いたセリフは、表示に戻るまで再生されない", async () => {
    const { studio, api, advance } = await boot({ presence: AUTO });
    setVisibility("hidden");
    api.emit.push(studio.payloadOf("非表示の間の知らせ"));
    await flush();
    const whileHidden = studio.startedTexts();
    setVisibility("visible");
    await advance(3000);
    expect([whileHidden, studio.finishedTexts()]).toEqual([[], ["非表示の間の知らせ"]]);
  });

  it("ページが見えない間は天気を取らず、見えるようになると取る", async () => {
    const { api, timers } = await boot({ presence: HIDDEN });
    api.emit.presence(MANUAL);
    await flush();
    setVisibility("hidden");
    const timersWhilePageHidden = timers.size();
    setVisibility("visible");
    await flush();
    expect([timersWhilePageHidden, timers.size(), api.weather.calls.length]).toEqual([0, 1, 1]);
  });
});

describe("renderer の組み立て: セリフの順序と状態", () => {
  it("挨拶の応答が返る前にクリックで割り込んでも、挨拶は失われず、呼びかけのセリフの後に出る", async () => {
    const { studio, api, advance, clickCanvas } = await boot({ presence: AUTO });
    const pending = gate();
    api.gates.set("greeting", pending.promise);
    api.emit.presence(MANUAL);
    clickCanvas();
    await advance(500);
    pending.open();
    await advance(4000);
    expect(studio.finishedTexts()).toEqual([FIXED_LINES["tap-1"].text, FIXED_LINES["greet-morning"].text]);
  });

  it("利用者起点のセリフを続けて要求すると、取得中に押しのけられたセリフは後から流れず、後の 1 つだけが再生される", async () => {
    const news = (id: string): NewsItem => ({
      id,
      source: "rss",
      title: id,
      summary: null,
      url: null,
      tag: "tag",
      publishedAt: AT,
      reactionText: null,
    });
    const { studio, api, advance } = await boot({ store: { ...EMPTY_STORE, news: [news("a"), news("b")] }, presence: MANUAL });
    await advance(3000);
    const pending = gate();
    api.gates.set("news-reaction", pending.promise);
    click("launcher:news");
    await flush();
    const rows = Array.from(document.querySelectorAll<HTMLElement>('[name="news-item"]'));
    const first = rows.find((row) => row.querySelector(".news-title")?.textContent === "a");
    const second = rows.find((row) => row.querySelector(".news-title")?.textContent === "b");
    first?.click();
    second?.click();
    pending.open();
    await advance(6000);
    expect(studio.finishedTexts().filter((line) => line.startsWith("news-"))).toEqual(["news-b"]);
  });

  it("セリフを要求した時点から再生が終わるまで描画の負荷は active で、終わると idle に戻る", async () => {
    const { api, advance, clickCanvas, loads } = await boot({ presence: MANUAL });
    await advance(3000);
    const pending = gate();
    api.gates.set("tap", pending.promise);
    clickCanvas();
    await advance(300);
    const tapRequested = api.requests.some((trigger) => trigger.kind === "tap");
    const loadWhilePending = loads.at(-1);
    pending.open();
    await advance(3000);
    expect([tapRequested, loadWhilePending, loads.at(-1)]).toEqual([true, "active", "idle"]);
  });

  it("bootStage が失敗で終わらず例外で落ちても、HUD だけで続ける", async () => {
    await boot({ bootStage: () => Promise.reject(new Error("WebGL2 を作れない")) });
    expect([text("bubble"), marks().includes("launcher-handle")]).toEqual([UI_MESSAGES.sceneFailed, true]);
  });
});

describe("renderer の組み立て: 依頼の作成", () => {
  const TITLE = "調査してください";
  const BASE = storeWith({ chats: [chat("c1", true)] });
  const WITH_REQUEST: StoreData = {
    ...BASE,
    requests: [
      {
        id: "r-new",
        title: TITLE,
        kind: "調査",
        priority: "中",
        detail: "",
        createdAt: AT,
        status: "open",
        claimedBy: null,
        replies: [],
      },
    ],
  };

  const createRequest = async (reply: Result<StoreData, StoreFailure | IpcFailure>) => {
    const harness = await boot({ store: BASE, link: "connected", presence: AUTO });
    harness.api.mutateReply.current = () => reply;
    click("launcher:requests");
    await flush();
    const title = field("request-title");
    if (title !== null) title.value = TITLE;
    document.querySelector<HTMLElement>('[name="request-create"]')?.click();
    await flush();
    await harness.advance(2000);
    return harness;
  };

  it("依頼の保存に成功すると、新しい依頼の id でセリフを要求し、吹き出しに追加した旨が出る", async () => {
    const { api } = await createRequest({ ok: true, value: WITH_REQUEST });
    expect([
      api.requests.filter((trigger) => trigger.kind === "request-created"),
      text("bubble"),
    ]).toEqual([[{ kind: "request-created", requestId: "r-new" }], renderTemplate("request-created", { title: TITLE })]);
  });

  it("依頼の保存が失敗した時は、セリフを要求せず、吹き出しにも出ない", async () => {
    const { api } = await createRequest({ ok: false, code: "store-limit-exceeded" });
    expect([
      api.mutations.map((mutation) => mutation.op),
      api.requests.some((trigger) => trigger.kind === "request-created"),
      text("bubble") === renderTemplate("request-created", { title: TITLE }),
    ]).toEqual([["request.create"], false, false]);
  });
});

describe("renderer の組み立て: 保存の失敗", () => {
  const addSchedule = async (code: StoreFailure | IpcFailure) => {
    const harness = await boot();
    harness.api.mutateReply.current = () => ({ ok: false, code });
    click("launcher:schedule");
    await flush();
    const title = field("title");
    if (title !== null) title.value = "会議";
    document.querySelector<HTMLElement>('[name="add"]')?.click();
    await flush();
    return harness;
  };

  it("予定の追加が store-io で失敗すると、吹き出しに保存できなかった旨が出る", async () => {
    const { api, advance } = await addSchedule("store-io");
    await advance(TELL_MS);
    expect([api.mutations.map((mutation) => mutation.op), text("bubble")]).toEqual([["schedule.add"], "保存できませんでした。"]);
  });

  it("予定の追加がほかの失敗コード（store-limit-exceeded）で失敗した時は、吹き出しに出さない", async () => {
    const { advance } = await addSchedule("store-limit-exceeded");
    await advance(TELL_MS);
    expect(text("bubble")).toBe("panel-open");
  });

  it("ステージの起動を待っている間に予定の追加が store-io で失敗しても、吹き出しに保存できなかった旨がすぐ出る", async () => {
    const stageReady = gate();
    const { api, booted } = launch({ stageGate: stageReady.promise });
    api.mutateReply.current = () => ({ ok: false, code: "store-io" });
    await flush();
    click("launcher:schedule");
    await flush();
    const title = field("title");
    if (title !== null) title.value = "会議";
    document.querySelector<HTMLElement>('[name="add"]')?.click();
    await flush();
    const whileWaiting = text("bubble");
    stageReady.open();
    await booted;
    expect([api.mutations.map((mutation) => mutation.op), whileWaiting]).toEqual([["schedule.add"], "保存できませんでした。"]);
  });
});

describe("renderer の組み立て: 「Orca を開く」", () => {
  it("開く操作が orca-app-missing を返すと、吹き出しに見つからなかった旨が出る。成功した時は出ない", async () => {
    const { api, advance } = await boot({ store: ORCA_STORE, link: "connected" });
    click("orca-open-button");
    await flush();
    await advance(TELL_MS);
    const afterSuccess = text("bubble");
    api.orcaOpenReply.current = { ok: false, code: "orca-app-missing" };
    click("orca-open-button");
    await flush();
    await advance(TELL_MS);
    expect([afterSuccess, text("bubble")]).toEqual(["", "Orca.app が見つかりませんでした。設定でパスを確かめてください。"]);
  });
});

describe("renderer の組み立て: セリフの再生中の失敗の知らせ", () => {
  type Harness = Awaited<ReturnType<typeof boot>>;

  const FAILURES = [
    {
      name: "保存の失敗（store-io）",
      message: "保存できませんでした。",
      ready: async (): Promise<Harness> => {
        const harness = await boot();
        click("launcher:schedule");
        await flush();
        await harness.advance(TELL_MS);
        return harness;
      },
      fail: async ({ api }: Harness): Promise<void> => {
        api.mutateReply.current = () => ({ ok: false, code: "store-io" });
        const title = field("title");
        if (title !== null) title.value = "会議";
        document.querySelector<HTMLElement>('[name="add"]')?.click();
        await flush();
      },
    },
    {
      name: "Orca.app が見つからない（orca-app-missing）",
      message: "Orca.app が見つかりませんでした。設定でパスを確かめてください。",
      ready: (): Promise<Harness> => boot({ store: ORCA_STORE, link: "connected" }),
      fail: async ({ api }: Harness): Promise<void> => {
        api.orcaOpenReply.current = { ok: false, code: "orca-app-missing" };
        click("orca-open-button");
        await flush();
      },
    },
  ];

  it.each(FAILURES)(
    "$name: セリフの再生中に起きても、次の tick で失敗の文言の先頭から出て、文字送りが終わると全文が残る",
    async ({ message, ready, fail }) => {
      const harness = await ready();
      harness.api.emit.push(harness.studio.payloadOf("お知らせです"));
      await harness.advance(300);
      await fail(harness);
      await harness.advance(STEP_MS);
      const afterTick = text("bubble") ?? "";
      await harness.advance(TELL_MS);
      expect([afterTick !== "" && message.startsWith(afterTick), text("bubble")]).toEqual([true, message]);
    },
  );
});

describe("renderer の組み立て: 通知のパネルの既読", () => {
  const readAllCount = (mutations: readonly StoreMutation[]): number =>
    mutations.filter((mutation) => mutation.op === "notice.read-all").length;

  it("ランチャーから通知のパネルを開くと、未読があれば notice.read-all を 1 回だけ渡し、未読が無ければ渡さない", async () => {
    const unread = await boot({ store: storeWith({ notices: [notice("n1", false), notice("n2", true)] }), link: "connected" });
    click("launcher:notices");
    await flush();
    const whenUnread = readAllCount(unread.api.mutations);
    const allRead = await boot({ store: storeWith({ notices: [notice("n1", true)] }), link: "connected" });
    click("launcher:notices");
    await flush();
    expect([whenUnread, readAllCount(allRead.api.mutations)]).toEqual([1, 0]);
  });

  it("通知のパネルを開いたまま非表示になった後に届いた未読の通知は、既読にならない", async () => {
    const { api } = await boot({ link: "connected", presence: MANUAL });
    click("launcher:notices");
    await flush();
    api.emit.presence(HIDDEN);
    api.emit.store(storeWith({ notices: [notice("n1", false)] }));
    await flush();
    expect(readAllCount(api.mutations)).toBe(0);
  });
});

describe("renderer の組み立て: 開いているパネルの描き直し", () => {
  const CHAT_STORE = storeWith({ chats: [chat("c1", true), chat("c2", false)], messages: [] });

  it("入力欄の書きかけは、保存データの変化でパネルを描き直しても、値・選択・フォーカスが残る", async () => {
    const { api } = await boot({ store: CHAT_STORE, link: "connected" });
    click("launcher:requests");
    await flush();
    const before = field("chat-text");
    before?.focus();
    if (before !== null) before.value = "書きかけ";
    before?.setSelectionRange(1, 2);
    api.emit.store(storeWith({ chats: CHAT_STORE.orca.chats, messages: [{ id: "m1", chatId: "c1", role: "bot", text: "返信", at: AT }] }));
    const after = field("chat-text");
    expect([after === before, after?.value, document.activeElement === after, [after?.selectionStart, after?.selectionEnd]]).toEqual([
      false,
      "書きかけ",
      true,
      [1, 2],
    ]);
  });

  it("パネルをスクロールした状態で保存データの変化を受けて描き直しても、スクロール位置が保たれる。別のパネルを開くと先頭から", async () => {
    const { api } = await boot({ store: CHAT_STORE, link: "connected" });
    const body = (): HTMLElement | null => document.querySelector<HTMLElement>(".panel-body");
    const messages = (): HTMLElement | null => document.querySelector<HTMLElement>(".chat-messages");
    click("launcher:requests");
    await flush();
    const bodyBefore = body();
    if (bodyBefore !== null) bodyBefore.scrollTop = 120;
    const messagesBefore = messages();
    if (messagesBefore !== null) messagesBefore.scrollTop = 45;
    api.emit.store(storeWith({ chats: CHAT_STORE.orca.chats, messages: [{ id: "m1", chatId: "c1", role: "bot", text: "返信", at: AT }] }));
    const redrawn = body() !== bodyBefore;
    const afterRedraw = [body()?.scrollTop, messages()?.scrollTop];
    click("launcher:tasks");
    await flush();
    expect([redrawn, afterRedraw, body()?.scrollTop]).toEqual([true, [120, 45], 0]);
  });

  it("チャットを選ぶと、選んだチャットの会話でパネルが描き直される", async () => {
    const store = storeWith({
      chats: [chat("c1", true), chat("c2", false)],
      messages: [
        { id: "m1", chatId: "c1", role: "bot", text: "一番目の会話", at: AT },
        { id: "m2", chatId: "c2", role: "bot", text: "二番目の会話", at: AT },
      ],
    });
    await boot({ store, link: "connected" });
    click("launcher:requests");
    await flush();
    document.querySelector<HTMLElement>('[name="chat-select"][data-chat-id="c2"]')?.click();
    expect(Array.from(document.querySelectorAll(".chat-message-text"), (element) => element.textContent)).toEqual(["二番目の会話"]);
  });

  it("チャットを選んでも、依頼フォームの書きかけとパネルのスクロール位置は残り、チャットの入力欄の書きかけは引き継がれず、送り先は選んだチャットになる", async () => {
    await boot({ store: CHAT_STORE, link: "connected" });
    click("launcher:requests");
    await flush();
    const title = field("request-title");
    if (title !== null) title.value = "書きかけの依頼";
    const chatText = field("chat-text");
    if (chatText !== null) chatText.value = "書きかけの返信";
    const body = document.querySelector<HTMLElement>(".panel-body");
    if (body !== null) body.scrollTop = 120;
    document.querySelector<HTMLElement>('[name="chat-select"][data-chat-id="c2"]')?.click();
    expect([
      field("request-title")?.value,
      field("chat-text")?.value,
      document.querySelector<HTMLElement>(".panel-body")?.scrollTop,
      Array.from(document.querySelectorAll('[name="request-chat"] option[selected]'), (option) => option.getAttribute("value")),
    ]).toEqual(["書きかけの依頼", "", 120, ["c2"]]);
  });

  describe("IME の変換中", () => {
    const reply = (id: string, body: string): StoreData =>
      storeWith({
        chats: CHAT_STORE.orca.chats,
        messages: [{ id, chatId: "c1", role: "bot", text: body, at: AT }],
      });

    const watchPanelDraws = (): { readonly count: () => number; readonly stop: () => void } => {
      const drawn = { count: 0 };
      const observer = new MutationObserver((records) => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node instanceof HTMLElement && node.getAttribute(UI_ATTRIBUTE) === UI_MARKS.panel) drawn.count += 1;
          }
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      return { count: () => drawn.count, stop: () => observer.disconnect() };
    };

    const compose = (target: HTMLElement | null, phase: "compositionstart" | "compositionend"): void => {
      target?.dispatchEvent(new Event(phase, { bubbles: true }));
    };

    it("入力欄が変換中の間は、保存データが変わってもパネルを描き直さず、変換が終わった後に、最後の保存データで 1 回だけ描き直す", async () => {
      const { api } = await boot({ store: CHAT_STORE, link: "connected" });
      click("launcher:requests");
      await flush();
      const input = field("chat-text");
      const watch = watchPanelDraws();
      compose(input, "compositionstart");
      api.emit.store(reply("m1", "一つ目の返信"));
      api.emit.store(reply("m2", "二つ目の返信"));
      await flush();
      const whileComposing = [watch.count(), field("chat-text") === input];
      compose(input, "compositionend");
      await flush();
      watch.stop();
      expect([
        whileComposing,
        watch.count(),
        Array.from(document.querySelectorAll(".chat-message-text"), (element) => element.textContent),
      ]).toEqual([[0, true], 1, ["二つ目の返信"]]);
    });

    it("変換の間に保存データの変化が無ければ、変換が終わってもパネルを描き直さない", async () => {
      await boot({ store: CHAT_STORE, link: "connected" });
      click("launcher:requests");
      await flush();
      const input = field("chat-text");
      const watch = watchPanelDraws();
      compose(input, "compositionstart");
      compose(input, "compositionend");
      await flush();
      watch.stop();
      expect(watch.count()).toBe(0);
    });
  });

  it("設定の保存で MCP の設定が変わったら、描き直す前に MCP の情報を取り直す", async () => {
    const { api } = await boot();
    click("launcher:settings");
    await sleep(20);
    const urlBefore = document.querySelector(".mcp-url")?.textContent ?? null;
    api.mcp.current = { state: "listening", url: "http://127.0.0.1:47822/mcp", token: "token-1" };
    api.emit.store({ ...EMPTY_STORE, settings: { ...EMPTY_STORE.settings, mcp: { enabled: true, port: 47822 } } });
    await sleep(20);
    expect([urlBefore, document.querySelector(".mcp-url")?.textContent ?? null, api.calls.mcpInfo]).toEqual([
      "http://127.0.0.1:47821/mcp",
      "http://127.0.0.1:47822/mcp",
      2,
    ]);
  });
});
