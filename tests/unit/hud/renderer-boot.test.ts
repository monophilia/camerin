import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ROOM_LAYOUT,
  EMPTY_ORCA,
  EMPTY_STORE,
  FIXED_LINES,
  ORCA_ONLY_UI,
  UI_ATTRIBUTE,
  UI_MARKS,
  UI_MESSAGES,
} from "../../../src/contract/types";
import type {
  AudioPort,
  Expression,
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
  SceneBootFailure,
  SceneHandles,
  SpeechPayload,
  SpeechTrigger,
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

const AUTO: PresenceNotice = { mode: "auto", intent: "autonomous", onBattery: false };
const MANUAL: PresenceNotice = { mode: "manual", intent: "attentive", onBattery: false };
const HIDDEN: PresenceNotice = { mode: "hidden", intent: "attentive", onBattery: false };

const WEATHER: WeatherView = { city: "東京", condition: "晴れ", tempC: 12, humidityPct: 40, hourly: [], fetchedAt: AT };

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>テスト新聞</title><item><title>見出し</title><link>https://example.com/a</link><pubDate>Tue, 15 Dec 2026 09:00:00 GMT</pubDate></item></channel></rss>`;

const orcaMarks: readonly string[] = ORCA_ONLY_UI;

const selectorOf = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

const marks = (): readonly string[] =>
  Array.from(document.querySelectorAll(`[${UI_ATTRIBUTE}]`), (element) => element.getAttribute(UI_ATTRIBUTE) ?? "");

const text = (mark: string): string | null => document.querySelector(selectorOf(mark))?.textContent ?? null;

const click = (mark: string): void => {
  document.querySelector<HTMLElement>(selectorOf(mark))?.click();
};

const badgeText = (): string | null =>
  document.querySelector(`${selectorOf("launcher:notices")} ${selectorOf(UI_MARKS.badge)}`)?.textContent ?? null;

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
    finishedTexts: (): readonly string[] =>
      playbacks
        .filter((playback) => playback.stoppedMs !== null && playback.stoppedMs - playback.startedMs >= LINE_MS)
        .map((playback) => playback.text),
  };
};

const createScene = () => {
  const visibleCalls: boolean[] = [];
  const hit = { current: true };
  const frameRef: { current: ((dtMs: number) => RenderLoad) | null } = { current: null };
  const handles: SceneHandles = {
    layout: DEFAULT_ROOM_LAYOUT,
    rig: {
      setPose: () => undefined,
      playLoop: () => undefined,
      playOnce: () => undefined,
      clipFinished: () => true,
      setVisemes: () => undefined,
      setExpression: () => undefined,
      setBlink: () => undefined,
    },
    playNodeClip: () => undefined,
    isCharacterHit: () => hit.current,
    aspect: () => 1.6,
    setVisible: (visible) => {
      visibleCalls.push(visible);
    },
    setOnBattery: () => undefined,
    run: (frame) => {
      frameRef.current = frame;
    },
  };
  return { handles, visibleCalls, hit, frameRef };
};

const createApi = (studio: ReturnType<typeof createStudio>, initial: { store: StoreData; presence: PresenceNotice; link: OrcaLinkState }) => {
  const requests: SpeechTrigger[] = [];
  const mutations: StoreMutation[] = [];
  const order: string[] = [];
  const calls = { mcpInfo: 0 };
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
    storeSnapshot: async () => initial.store,
    storeMutate: async (mutation) => {
      mutations.push(mutation);
      const reply = mutateReply.current(mutation);
      if (reply.ok) latest.current = reply.value;
      return reply;
    },
    speechRequest: async (trigger) => {
      requests.push(trigger);
      if (trigger.kind === "panel-open" && trigger.panel === "weather") order.push("speechRequest:weather");
      await gates.get(trigger.kind);
      const line = lineOf(trigger);
      return { ok: true, value: studio.payloadOf(line.text, line.expression) };
    },
    weatherGet: async () => {
      await sleep(10);
      order.push("weatherGet");
      return { ok: true, value: WEATHER };
    },
    newsRaw: async () => ({ ok: true, value: [{ url: "https://example.com/feed", xml: RSS }] }),
    mcpInfo: async () => {
      calls.mcpInfo += 1;
      return mcp.current;
    },
    mcpRegenerateToken: async () => mcp.current,
    windowHide: async () => undefined,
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
  return { api, requests, mutations, order, calls, gates, mutateReply, orcaOpenReply, mcp, emit };
};

type BootOptions = {
  readonly store?: StoreData;
  readonly presence?: PresenceNotice;
  readonly link?: OrcaLinkState;
  readonly scene?: Result<SceneHandles, SceneBootFailure>;
};

const boot = async (options: BootOptions = {}) => {
  const studio = createStudio();
  const scene = createScene();
  const api = createApi(studio, {
    store: options.store ?? EMPTY_STORE,
    presence: options.presence ?? AUTO,
    link: options.link ?? "disconnected",
  });
  const canvas = document.createElement("canvas");
  canvas.setAttribute(UI_ATTRIBUTE, UI_MARKS.canvas);
  const hudRoot = document.createElement("div");
  document.body.replaceChildren(canvas, hudRoot);
  await bootRenderer({
    api: api.api,
    canvas,
    hudRoot,
    audio: studio.audio,
    rng: createRng(7),
    clock: () => NOW,
    bootScene: async () => options.scene ?? { ok: true, value: scene.handles },
  });
  await flush();
  const loads: RenderLoad[] = [];
  const advance = async (ms: number): Promise<void> => {
    for (const _ of Array.from({ length: Math.ceil(ms / STEP_MS) })) {
      studio.clock.nowMs += STEP_MS;
      const load = scene.frameRef.current?.(STEP_MS);
      if (load !== undefined) loads.push(load);
      await flush();
    }
  };
  const clickCanvas = (): void => {
    canvas.dispatchEvent(new MouseEvent("click", { clientX: 40, clientY: 40, bubbles: true }));
  };
  return { studio, scene, api, advance, clickCanvas, loads };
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

describe("renderer の組み立て: HUD", () => {
  it("ts-boot-scene-failed: シーンの起動に失敗しても HUD は出て、吹き出しに読み込めなかった旨が出る", async () => {
    await boot({ scene: { ok: false, code: "asset-load-failed" } });
    expect([text("bubble"), marks().includes("launcher-handle")]).toEqual([UI_MESSAGES.sceneFailed, true]);
  });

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

  it("ts-boot-link-drop: タスクのパネルを開いたまま未接続になると、パネルが閉じ、Orca の UI が消える", async () => {
    const { api } = await boot({ store: ORCA_STORE, link: "connected" });
    click("launcher:tasks");
    await flush();
    expect(marks()).toContain("panel");
    api.emit.link("disconnected");
    expect([marks().includes("panel"), marks().filter((mark) => orcaMarks.includes(mark))]).toEqual([false, []]);
  });

  it("ts-boot-badge: 未読の通知が 2 件になると、通知の項目のバッジが 2 になる", async () => {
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

  it("ts-boot-panel: 天気のパネルは天気の取得が終わってから panel-open のセリフを要求し、ニュースのパネルは取得した RSS を保存する", async () => {
    const { api } = await boot();
    click("launcher:weather");
    await sleep(60);
    click("launcher:news");
    await sleep(60);
    expect([api.order, api.mutations.map((mutation) => mutation.op)]).toEqual([
      ["weatherGet", "speechRequest:weather"],
      ["news.ingest-rss"],
    ]);
  });
});

describe("renderer の組み立て: 行動とクリック", () => {
  it("ts-boot-click: キャラクターに当たるクリックの後、行動が進むと tap のセリフを要求する。当たらないクリックでは要求しない", async () => {
    const { scene, api, advance, clickCanvas } = await boot({ presence: MANUAL });
    scene.hit.current = false;
    clickCanvas();
    await advance(2000);
    const requestsAfterMiss = [...api.requests];
    scene.hit.current = true;
    clickCanvas();
    await advance(2000);
    const requestsAfterHit = [...api.requests];
    expect([
      requestsAfterHit.some((trigger) => trigger.kind === "tap"),
      requestsAfterMiss.some((trigger) => trigger.kind === "tap"),
    ]).toEqual([true, false]);
  });

  it("ts-boot-click-auto: 自動表示の間のキャンバスのクリックは、行動に渡さない。手動表示の間は渡す", async () => {
    const { api, advance, clickCanvas } = await boot({ presence: AUTO });
    const taps = (): number => api.requests.filter((trigger) => trigger.kind === "tap").length;
    clickCanvas();
    await advance(2000);
    const clicksWhileAuto = taps();
    api.emit.presence(MANUAL);
    await advance(500);
    clickCanvas();
    await advance(2000);
    const clicksWhileManual = taps();
    expect([clicksWhileAuto, clicksWhileManual]).toEqual([0, 1]);
  });
});

describe("renderer の組み立て: セリフの再生", () => {
  it("ts-boot-presence: 在席が manual になると挨拶のセリフを要求し、hidden になるとシーンを止めて再生中の音声も止める", async () => {
    const { studio, scene, api, advance } = await boot({ presence: AUTO });
    api.emit.presence(MANUAL);
    await advance(300);
    api.emit.presence(HIDDEN);
    expect([api.requests[0], scene.visibleCalls.at(-1), studio.audioStops()]).toEqual([{ kind: "greeting" }, false, 1]);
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
});

describe("renderer の組み立て: シーンが無い間のセリフ", () => {
  const FAILED: Result<SceneHandles, SceneBootFailure> = { ok: false, code: "asset-load-failed" };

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

  it("シーンの起動に失敗しても、main から届いたセリフは、起動失敗の文言の後に吹き出しへ出る", async () => {
    const frames = stubAnimationFrames();
    const { studio, api } = await boot({ scene: FAILED, presence: AUTO });
    const failed = text("bubble");
    api.emit.push(studio.payloadOf("MCP からの発話"));
    await frames.run(2000);
    expect([failed, text("bubble")]).toEqual([UI_MESSAGES.sceneFailed, "MCP からの発話"]);
  });

  it("シーンの起動に失敗しても、手動表示の挨拶は吹き出しに出る", async () => {
    const frames = stubAnimationFrames();
    await boot({ scene: FAILED, presence: MANUAL });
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

  it("bootScene が失敗で終わらず例外で落ちても、HUD だけで続ける", async () => {
    const studio = createStudio();
    const api = createApi(studio, { store: EMPTY_STORE, presence: AUTO, link: "disconnected" });
    const canvas = document.createElement("canvas");
    const hudRoot = document.createElement("div");
    document.body.replaceChildren(canvas, hudRoot);
    await bootRenderer({
      api: api.api,
      canvas,
      hudRoot,
      audio: studio.audio,
      rng: createRng(7),
      clock: () => NOW,
      bootScene: () => Promise.reject(new Error("WebGL2 を作れない")),
    });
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

  it("シーンの起動を待っている間に予定の追加が store-io で失敗しても、吹き出しに保存できなかった旨がすぐ出る", async () => {
    const studio = createStudio();
    const scene = createScene();
    const api = createApi(studio, { store: EMPTY_STORE, presence: AUTO, link: "disconnected" });
    api.mutateReply.current = () => ({ ok: false, code: "store-io" });
    const canvas = document.createElement("canvas");
    const hudRoot = document.createElement("div");
    document.body.replaceChildren(canvas, hudRoot);
    const sceneReady = gate();
    const booted = bootRenderer({
      api: api.api,
      canvas,
      hudRoot,
      audio: studio.audio,
      rng: createRng(7),
      clock: () => NOW,
      bootScene: async () => {
        await sceneReady.promise;
        return { ok: true, value: scene.handles };
      },
    });
    click("launcher:schedule");
    await flush();
    const title = field("title");
    if (title !== null) title.value = "会議";
    document.querySelector<HTMLElement>('[name="add"]')?.click();
    await flush();
    const whileWaiting = text("bubble");
    sceneReady.open();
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
