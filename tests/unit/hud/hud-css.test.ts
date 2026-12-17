import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HUD_LAYOUT, LAUNCHER, LIST_GLASS, PANE_STATE, UI_ATTRIBUTE, UI_MARKS } from "../../../src/contract/types";

const CSS_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "../../../src/renderer/hud/hud.css");

const NARROW_QUERY = `(max-width: ${HUD_LAYOUT.narrowBelowPx - 1}px)`;
const TIGHT_QUERY = `(max-width: ${HUD_LAYOUT.tightBelowPx - 1}px)`;
const TOP_BAR = `[${UI_ATTRIBUTE}="${UI_MARKS.topBar}"]`;
const TODO_BUTTON = `[${UI_ATTRIBUTE}="${UI_MARKS.todoButton}"]`;
const VOICE_TOGGLE = `[${UI_ATTRIBUTE}="${UI_MARKS.voiceToggle}"]`;
const BUBBLE = `[${UI_ATTRIBUTE}="${UI_MARKS.bubble}"]`;
const POPOVER = `[${UI_ATTRIBUTE}="${UI_MARKS.weatherPopover}"]`;
const HANDLE = `[${UI_ATTRIBUTE}="${UI_MARKS.launcherHandle}"]`;
const FAB_BADGE = `${HANDLE} [${UI_ATTRIBUTE}="${UI_MARKS.badge}"]`;
const ITEM_BADGE = `.launcher-item-icon [${UI_ATTRIBUTE}="${UI_MARKS.badge}"]`;
const MID_QUERY = `(min-width: ${HUD_LAYOUT.narrowBelowPx}px) and (max-width: ${HUD_LAYOUT.midBelowPx - 1}px)`;
const CHAT_BAR = `[${UI_ATTRIBUTE}="${UI_MARKS.chatBar}"]`;
const ITEM_STACK = `[${UI_ATTRIBUTE}="item-stack"]`;
const MENU = `[${UI_ATTRIBUTE}="${UI_MARKS.launcherMenu}"]`;
const PANEL = `[${UI_ATTRIBUTE}="${UI_MARKS.panel}"]`;
const PANEL_BACKDROP = `[${UI_ATTRIBUTE}="${UI_MARKS.panelBackdrop}"]`;
const LAUNCHER_BACKDROP = `[${UI_ATTRIBUTE}="${UI_MARKS.launcherBackdrop}"]`;
const BUBBLE_BOTTOM_MAX = "22vh";
const ERROR_LABEL = '.task-row[data-state="failed"] .task-state, .notice-row[data-kind="error"] .notice-kind';
const WIDE_QUERY = `(min-width: ${HUD_LAYOUT.narrowBelowPx}px)`;
const LIST_ROWS = ".news-item, .chat-select, .notice-select, .task-row, .schedule-row, .todo-row";
const FAB_NARROW_BOTTOM_PX = 16;
const STACK_WIDE_MAX_WIDTH_PX = 560;
const STACK_WIDE_MARGIN_PX = 32;
const SPLIT_LAYOUT = '.split[data-layout="split"]';
const SPLIT_STACKED = '.split[data-layout="stacked"]';
const PANE = `[${UI_ATTRIBUTE}="${UI_MARKS.workspacePane}"]`;
const PANE_TOGGLE = `[${UI_ATTRIBUTE}="${UI_MARKS.paneToggle}"]`;
const PANE_TABS = `[${UI_ATTRIBUTE}="${UI_MARKS.paneTabs}"]`;
const PANE_SLOT = `[${UI_ATTRIBUTE}="${UI_MARKS.paneSlot}"]`;
const PANE_OPEN = `html[${PANE_STATE.attribute}="${PANE_STATE.open}"]`;
const PANE_CLOSED = `html[${PANE_STATE.attribute}="${PANE_STATE.closed}"]`;
const DOCKED_PANEL = `[${UI_ATTRIBUTE}="${UI_MARKS.panel}"][data-docked]`;
const OPEN_COMPACT_QUERY = `(min-width: ${HUD_LAYOUT.narrowBelowPx}px) and (max-width: ${HUD_LAYOUT.workspacePane.openCompactBelowPx - 1}px)`;
const OPEN_TIGHT_QUERY = `(min-width: ${HUD_LAYOUT.narrowBelowPx}px) and (max-width: ${HUD_LAYOUT.workspacePane.openTightBelowPx - 1}px)`;
const COMPACT_VARIABLES = ["--top-h", "--top-date-size", "--top-icon-size", "--top-weather-pad", "--top-pill-pad", "--bubble-size"] as const;
const TIGHT_SHARED_VARIABLES = ["--top-h", "--top-time-size", "--top-date-size", "--top-icon-size", "--bubble-size"] as const;
const PANE_OPEN_PADDING = ["--top-weather-pad", "--top-pill-pad"] as const;
const WEATHER_TEXT = [".weather-condition", ".weather-city"].map((part) => `${PANE_OPEN} [${UI_ATTRIBUTE}="weather-widget"] ${part}`).join(", ");

type Block = { readonly head: string; readonly body: string };
type Rule = { readonly media: string | null; readonly selector: string; readonly declarations: Readonly<Record<string, string>> };

const squash = (text: string): string => text.replace(/\s+/g, " ").trim();

const splitBlocks = (text: string): readonly Block[] => {
  const blocks: Block[] = [];
  let depth = 0;
  let headStart = 0;
  let bodyStart = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (char === "{") {
      bodyStart = depth === 0 ? index + 1 : bodyStart;
      depth += 1;
    }
    if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        blocks.push({ head: squash(text.slice(headStart, bodyStart - 1)), body: text.slice(bodyStart, index) });
        headStart = index + 1;
      }
    }
  }
  return blocks;
};

const declarationsOf = (body: string): Readonly<Record<string, string>> =>
  Object.fromEntries(
    body
      .split(";")
      .map((declaration) => declaration.trim())
      .filter((declaration) => declaration.includes(":"))
      .map((declaration) => [squash(declaration.slice(0, declaration.indexOf(":"))), squash(declaration.slice(declaration.indexOf(":") + 1))]),
  );

const rulesOf = (css: string, media: string | null = null): readonly Rule[] =>
  splitBlocks(css).flatMap(({ head, body }) =>
    head.startsWith("@media")
      ? rulesOf(body, squash(head.replace(/^@media/, "")))
      : [{ media, selector: head, declarations: declarationsOf(body) }],
  );

const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");

const transitionProperties = (css: string): readonly string[] =>
  Array.from(css.matchAll(/(?<![\w-])transition(-property)?\s*:\s*([^;}]+)/g)).flatMap((match) =>
    (match[2] ?? "")
      .split(/,(?![^(]*\))/)
      .map((part) => (match[1] === undefined ? (part.trim().split(/\s+/)[0] ?? "") : part.trim())),
  );

describe("hud css", () => {
  const css = stripComments(readFileSync(CSS_PATH, "utf8"));
  const rules = rulesOf(css);
  const declaration = (selector: string, property: string, media: string | null = null): string | null =>
    rules.find((rule) => rule.selector === selector && rule.media === media)?.declarations[property] ?? null;

  const stagesOf = (property: string): readonly number[] =>
    [null, NARROW_QUERY, TIGHT_QUERY]
      .map((media) => declaration(":root", property, media))
      .reduce<readonly number[]>((stages, value) => [...stages, value === null ? (stages.at(-1) ?? Number.NaN) : Number.parseFloat(value)], []);

  it("th-css-top-bar: 最上部の行の高さは 40px・768px 未満 36px・600px 未満 32px で、行は折り返さず 5 列。時計を下げる規則は無い", () => {
    const { regular, compact, tight } = HUD_LAYOUT.topBar.heightPx;
    const heights = [null, NARROW_QUERY, TIGHT_QUERY].map((media) => declaration(":root", "--top-h", media));
    const nowrap = declaration(TOP_BAR, "white-space") === "nowrap";
    const columns = declaration(TOP_BAR, "grid-template-columns");
    expect({ heights, nowrap, columns, oldShift: css.includes("+ 44px") }).toEqual({
      heights: [`${regular}px`, `${compact}px`, `${tight}px`],
      nowrap: true,
      columns: "minmax(0, 1fr) auto auto auto minmax(auto, 1fr)",
      oldShift: false,
    });
  });

  it("th-css-top-bar: 行は上端に固定して左右に edgePx、列の間は gapPx。ピル・Todo のボタン・読み上げのボタン・天気は 2・3・4・5 列目で、天気は右端。吹き出しと詳細は行の下に置く", () => {
    const { edgePx, gapPx, bubbleGapPx } = HUD_LAYOUT.topBar;
    expect({
      position: declaration(TOP_BAR, "position"),
      display: declaration(TOP_BAR, "display"),
      edge: declaration(":root", "--top-edge"),
      gap: declaration(":root", "--top-gap"),
      bubbleGap: declaration(":root", "--bubble-gap"),
      edges: [declaration(TOP_BAR, "top"), declaration(TOP_BAR, "left"), declaration(TOP_BAR, "right")],
      columnGap: declaration(TOP_BAR, "column-gap"),
      columns: [".clock-pill", TODO_BUTTON, VOICE_TOGGLE, ".weather-slot"].map((selector) => declaration(selector, "grid-column")),
      voiceSize: [declaration(VOICE_TOGGLE, "width"), declaration(VOICE_TOGGLE, "height"), declaration(VOICE_TOGGLE, "border-radius")],
      slotAlign: declaration(".weather-slot", "justify-self"),
      bubbleTop: declaration(BUBBLE, "top"),
      popoverTop: declaration(POPOVER, "top"),
      popoverRight: declaration(POPOVER, "right"),
    }).toEqual({
      position: "fixed",
      display: "grid",
      edge: `${edgePx}px`,
      gap: `${gapPx}px`,
      bubbleGap: `${bubbleGapPx}px`,
      edges: ["var(--top-edge)", "calc(var(--stage-left) + var(--top-edge))", "var(--top-edge)"],
      columnGap: "var(--top-gap)",
      columns: ["2", "3", "4", "5"],
      voiceSize: ["var(--top-h)", "var(--top-h)", "50%"],
      slotAlign: "end",
      bubbleTop: "calc(var(--top-edge) + var(--top-h) + var(--bubble-gap))",
      popoverTop: "calc(var(--top-edge) + var(--top-h) + var(--top-gap))",
      popoverRight: "var(--top-edge)",
    });
  });

  it("th-css-top-scale: 幅が狭い段ほど、日付・Todo のアイコン・天気の余白・吹き出しの文字が小さくなり、時刻の文字は最後の段でだけ小さくなる", () => {
    const shrinks = (stages: readonly number[]): boolean => (stages[0] ?? 0) > (stages[1] ?? 0) && (stages[1] ?? 0) > (stages[2] ?? 0);
    const time = stagesOf("--top-time-size");
    expect({
      date: shrinks(stagesOf("--top-date-size")),
      todoIcon: shrinks(stagesOf("--top-icon-size")),
      weatherPadding: shrinks(stagesOf("--top-weather-pad")),
      bubble: shrinks(stagesOf("--bubble-size")),
      timeKeptUntilLast: time[0] === time[1] && (time[1] ?? 0) > (time[2] ?? 0),
    }).toEqual({ date: true, todoIcon: true, weatherPadding: true, bubble: true, timeKeptUntilLast: true });
  });

  it("th-css-bubble-above-head: 吹き出しの高さは、画面の高さの 22% から行の下端までに収まる（頭の上端は 22.7% より下）", () => {
    expect([declaration(BUBBLE, "max-height"), declaration(BUBBLE, "overflow-y")]).toEqual([
      `calc(${BUBBLE_BOTTOM_MAX} - var(--top-edge) - var(--top-h) - var(--bubble-gap))`,
      "auto",
    ]);
  });

  it("th-css-bubble-order: 吹き出しの重なりの順とポインターは吹き出しの基本の規則だけが決め、2 ペインのパネルを開いた時も幅によらず、吹き出しはパネル・天気の詳細・メニューの幕より後ろでポインターを受ける", () => {
    const z = (selector: string): number => Number.parseInt(declaration(selector, "z-index") ?? "", 10);
    const overriding = rules
      .filter((rule) => rule.selector.includes(BUBBLE) && !(rule.selector === BUBBLE && rule.media === null))
      .filter((rule) => "z-index" in rule.declarations || "pointer-events" in rule.declarations)
      .map((rule) => `${rule.media ?? ""} ${rule.selector}`);
    expect({
      overriding,
      behindPanel: z(BUBBLE) < z(PANEL),
      behindPopover: z(BUBBLE) < z(POPOVER),
      behindLauncherBackdrop: z(BUBBLE) < z(LAUNCHER_BACKDROP),
      pointer: declaration(BUBBLE, "pointer-events"),
    }).toEqual({ overriding: [], behindPanel: true, behindPopover: true, behindLauncherBackdrop: true, pointer: null });
  });

  it("th-css-settings-tabs: 設定のタブの行は折り返さず横にだけ流れてスクロールバーを出さず、閉じるボタンは縮まない。カードの枠の規則は無く、パネルの中の hidden は出さない", () => {
    expect({
      tabs: ["white-space", "overflow-x", "scrollbar-width", "min-width"].map((property) => declaration(".settings-tabs", property)),
      closeShrink: declaration(`[${UI_ATTRIBUTE}="${UI_MARKS.panelClose}"]`, "flex-shrink"),
      tabShrink: declaration('.settings-tabs [role="tab"]', "flex-shrink"),
      cardRules: rules.filter((rule) => rule.selector.includes("panel-fieldset")).length,
      hidden: declaration(".panel-body [hidden]", "display"),
    }).toEqual({
      tabs: ["nowrap", "auto", "none", "0"],
      closeShrink: "0",
      tabShrink: "0",
      cardRules: 0,
      hidden: "none",
    });
  });

  it("th-css-transition: スタイルシートの transition が掛かる属性は transform と opacity だけ", () => {
    const allowed: readonly string[] = LAUNCHER.animatedProperties;
    const properties = transitionProperties(css).filter((property) => property !== "none");
    const otherTransitionProperties = properties.filter((property) => !allowed.includes(property));
    expect(otherTransitionProperties).toEqual([]);
    expect(properties).toEqual(expect.arrayContaining([...LAUNCHER.animatedProperties]));
  });

  it("th-css-fab: ボタンは 56px の円で、767px 以下では 52px。バッジは右上（-3px と -2px）", () => {
    const desktop = declaration(HANDLE, "width");
    const narrow = declaration(HANDLE, "width", NARROW_QUERY);
    const badge = [
      declaration(FAB_BADGE, "top"),
      declaration(FAB_BADGE, "right"),
      declaration(ITEM_BADGE, "top"),
      declaration(ITEM_BADGE, "right"),
    ];
    expect({ desktop, narrow, badge }).toEqual({
      desktop: `${HUD_LAYOUT.fab.desktopSizePx}px`,
      narrow: `${HUD_LAYOUT.fab.narrowSizePx}px`,
      badge: [
        `${HUD_LAYOUT.badge.fab.topPx}px`,
        `${HUD_LAYOUT.badge.fab.rightPx}px`,
        `${HUD_LAYOUT.badge.item.topPx}px`,
        `${HUD_LAYOUT.badge.item.rightPx}px`,
      ],
    });
    expect([declaration(HANDLE, "height"), declaration(HANDLE, "border-radius")]).toEqual([`${HUD_LAYOUT.fab.desktopSizePx}px`, "50%"]);
  });

  it("th-css-bottom: チャット欄は高さ 44px、768px 未満で left 10px・right 76px で HUD_LAYOUT.chatBar と合い、768px 以上の規則（中央・幅）は無く、item スタックの bottom は --bar-inset を使う", () => {
    const { heightPx, narrowLeftPx, narrowRightPx, bottomPx } = HUD_LAYOUT.chatBar;
    const height = declaration(CHAT_BAR, "height");
    const wide = ["left", "width", "transform"].map((property) => declaration(CHAT_BAR, property));
    const narrow = [declaration(CHAT_BAR, "left", NARROW_QUERY), declaration(CHAT_BAR, "right", NARROW_QUERY)];
    const stackUsesBar = declaration(ITEM_STACK, "bottom")?.includes("var(--bar-inset)") === true;
    expect({ height, wide, narrow, stackUsesBar }).toEqual({
      height: `${heightPx}px`,
      wide: [null, null, null],
      narrow: [`${narrowLeftPx}px`, `${narrowRightPx}px`],
      stackUsesBar: true,
    });
    expect([declaration(CHAT_BAR, "bottom"), declaration(CHAT_BAR, "backdrop-filter")?.startsWith("blur(")]).toEqual([
      `max(${bottomPx}px, env(safe-area-inset-bottom))`,
      true,
    ]);
  });

  it("th-css-bottom: item スタックはチャット欄のすぐ上から始まり、ステージの中央に置き、768px 以上はステージの幅に収まる幅、768px 未満は左右いっぱい。768px 以上 1120px 未満の左寄せの規則は無い", () => {
    const stack = (property: string, media: string | null = null): string | null => declaration(ITEM_STACK, property, media);
    expect({
      bottom: stack("bottom"),
      centered: [stack("left"), stack("transform")],
      wideWidth: stack("width", WIDE_QUERY),
      midRules: rules.filter((rule) => rule.media === MID_QUERY && rule.selector === ITEM_STACK).length,
      narrowWidth: stack("width", NARROW_QUERY),
    }).toEqual({
      bottom: "max(12px, env(safe-area-inset-bottom), var(--bar-inset))",
      centered: ["calc(var(--stage-left) + (100vw - var(--stage-left)) / 2)", "translateX(-50%)"],
      wideWidth: `min(${STACK_WIDE_MAX_WIDTH_PX}px, calc(100vw - var(--stage-left) - ${STACK_WIDE_MARGIN_PX}px))`,
      midRules: 0,
      narrowWidth: "calc(100vw - 20px)",
    });
  });

  it("th-css-stack-scroll: item スタックの枠は触れず、カードの一覧だけが画面に収まる高さで縦に流れ、カードは縮まない", () => {
    expect({
      frame: [declaration(ITEM_STACK, "pointer-events"), declaration(ITEM_STACK, "max-height"), declaration(ITEM_STACK, "overflow-y")],
      list: [
        declaration(".stack-list", "max-height"),
        declaration(".stack-list", "overflow-y"),
        declaration(".stack-list", "pointer-events"),
        declaration(".stack-list[hidden]", "display"),
      ],
      card: declaration(".stack-card", "flex-shrink"),
      toggle: declaration(`[${UI_ATTRIBUTE}="item-stack-toggle"]`, "pointer-events"),
    }).toEqual({
      frame: ["none", null, null],
      list: ["min(44vh, 420px)", "auto", "auto", "none"],
      card: "0",
      toggle: "auto",
    });
  });

  it("th-css-card-status: 状態のラベルは縮まず折り返さない", () => {
    expect([declaration(".card-status", "flex-shrink"), declaration(".card-status", "white-space")]).toEqual(["0", "nowrap"]);
  });

  it("th-css-question-long: 畳んだ質問文は 3 行で切り、開いた質問文は切らない", () => {
    const clamped = '.question-text[data-clamped="true"] .question-body';
    expect({
      lines: declaration(clamped, "-webkit-line-clamp"),
      lineClamp: declaration(clamped, "line-clamp"),
      overflow: declaration(clamped, "overflow"),
      display: declaration(clamped, "display"),
    }).toEqual({ lines: "3", lineClamp: "3", overflow: "hidden", display: "-webkit-box" });
  });

  it("th-css-bottom: 768px 未満では、右下のボタンとメニューが --fab-lift だけ上がり、--bar-inset と --fab-lift の初期値は 0px。これまでの --stack-inset は無い", () => {
    const handleBottom = declaration(HANDLE, "bottom", NARROW_QUERY);
    const menuBottom = declaration(MENU, "bottom", NARROW_QUERY);
    const menuMaxHeight = declaration(MENU, "max-height", NARROW_QUERY);
    expect({
      handle: handleBottom?.includes("var(--fab-lift)"),
      menu: [menuBottom?.includes("var(--fab-lift)"), menuMaxHeight?.includes("var(--fab-lift)")],
      defaults: [declaration(":root", "--bar-inset"), declaration(":root", "--fab-lift")],
      staleVariable: css.includes("--stack-inset"),
    }).toEqual({ handle: true, menu: [true, true], defaults: ["0px", "0px"], staleVariable: false });
    expect(declaration(HANDLE, "bottom")?.includes("--fab-lift")).toBe(false);
  });

  it("th-css-bottom: 768px 未満のシートは幕つきで下端がチャット欄の上に収まり、チャット欄はシートの幕より手前。ペインに入れたパネルは固定の位置を持たず、ペインの枠を埋める", () => {
    const zOf = (selector: string, media: string | null): number => Number.parseInt(declaration(selector, "z-index", media) ?? "", 10);
    expect({
      sheetBottomUsesBar: declaration(PANEL, "bottom", NARROW_QUERY)?.includes("var(--bar-inset)"),
      sheetShowsBackdrop: declaration(PANEL_BACKDROP, "display", NARROW_QUERY),
      barAboveBackdrop: zOf(CHAT_BAR, NARROW_QUERY) > zOf(PANEL_BACKDROP, NARROW_QUERY),
      sheetAboveBackdrop: zOf(PANEL, NARROW_QUERY) > zOf(PANEL_BACKDROP, NARROW_QUERY),
      docked: ["position", "flex", "width", "height", "max-height", "min-height"].map((property) => declaration(DOCKED_PANEL, property)),
    }).toEqual({
      sheetBottomUsesBar: true,
      sheetShowsBackdrop: "block",
      barAboveBackdrop: true,
      sheetAboveBackdrop: true,
      docked: ["static", "1 1 auto", "auto", "auto", "none", "0"],
    });
  });

  it("th-css-bottom: 768px 未満で、チャット欄の右の空きは右下のボタンの左端より右に収まり、ボタンの下端は --fab-lift の分だけ上がる", () => {
    const fabRight = Number.parseFloat(declaration(HANDLE, "right", NARROW_QUERY) ?? "");
    const railClearance = HUD_LAYOUT.chatBar.narrowRightPx - (fabRight + HUD_LAYOUT.fab.narrowSizePx);
    expect({
      barLeavesFab: railClearance > 0,
      fabBottom: declaration(HANDLE, "bottom", NARROW_QUERY),
    }).toEqual({
      barLeavesFab: true,
      fabBottom: `calc(max(${FAB_NARROW_BOTTOM_PX}px, env(safe-area-inset-bottom)) + var(--fab-lift))`,
    });
  });

  it("th-split-css: 768px 以上で [data-split] は固定の位置と大きさを持たず、.split[data-layout=split] は一覧 minmax(200px, 2fr)・詳細 3fr の 2 列、stacked は縦の flex で、ペインは縦に流れる。チャットの右ペインは縦の flex で、会話の履歴が残りの高さを使って流れ、送信のフォームは下で縮まない。767px 以下では詳細を出していない時 .split-detail を隠し、会話の履歴は 200px で切る", () => {
    const wide = (selector: string, property: string): string | null => declaration(selector, property, WIDE_QUERY);
    const wideOf = (selector: string, properties: readonly string[]): readonly (string | null)[] => properties.map((property) => wide(selector, property));
    expect({
      frame: ["right", "bottom", "width", "height"].map((property) => wide("[data-split]", property)),
      columns: [declaration(SPLIT_LAYOUT, "display"), declaration(SPLIT_LAYOUT, "grid-template-columns"), declaration(SPLIT_LAYOUT, "height")],
      stacked: [declaration(SPLIT_STACKED, "display"), declaration(SPLIT_STACKED, "flex-direction"), declaration(SPLIT_STACKED, "height")],
      scroll: wide(".split-list, .split-detail", "overflow-y"),
      chatPane: {
        pane: wideOf('[data-split][data-panel="chat"] .split-detail', ["display", "flex-direction"]),
        view: wideOf("[data-split] .chat-view", ["display", "flex", "flex-direction", "min-height"]),
        messages: wideOf("[data-split] .chat-messages", ["flex", "min-height", "max-height"]),
        form: wide("[data-split] .chat-pane-form", "flex-shrink"),
      },
      narrowChatMessages: [
        declaration(".chat-messages", "max-height"),
        rules.filter((rule) => rule.media === NARROW_QUERY && rule.selector.includes(".chat-messages")).length,
      ],
      hiddenDetail: declaration('.split[data-detail="false"] .split-detail', "display", NARROW_QUERY),
      barRules: rules.filter((rule) => rule.selector === CHAT_BAR && rule.media === WIDE_QUERY).length,
    }).toEqual({
      frame: [null, null, null, null],
      columns: ["grid", `minmax(${HUD_LAYOUT.workspacePane.listMinPx}px, 2fr) 3fr`, "100%"],
      stacked: ["flex", "column", "100%"],
      scroll: "auto",
      chatPane: {
        pane: ["flex", "column"],
        view: ["flex", "1", "column", "0"],
        messages: ["1", "0", "none"],
        form: "0",
      },
      narrowChatMessages: ["200px", 0],
      hiddenDetail: "none",
      barRules: 0,
    });
  });

  it("th-split-css: パネルの枠は item スタックより手前、右下のボタンより後ろ", () => {
    const z = (selector: string): number => Number.parseInt(declaration(selector, "z-index") ?? "", 10);
    expect({ aboveStack: z(PANEL) > z(ITEM_STACK), belowFab: z(PANEL) < z(HANDLE) }).toEqual({ aboveStack: true, belowFab: true });
  });

  it("th-css-detail-gap: ニュースと通知の詳細は、題・要約・反応の文・本文をそれぞれ 1 行に置き、タグ・種類・日時・item の番号を間を空けて並べる。通知の行の種類と題も間を空けて並べる", () => {
    const detail = ".news-detail, .notice-detail";
    const fullRows = ".news-detail-title, .notice-detail-title, .news-summary, .news-reaction-text";
    const row = ".notice-select";
    const columnGap = (selector: string): number => Number.parseFloat((declaration(selector, "gap") ?? "").split(" ").at(-1) ?? "");
    expect({
      detail: [declaration(detail, "display"), declaration(detail, "flex-wrap"), columnGap(detail) > 0],
      fullRows: declaration(fullRows, "flex-basis"),
      noticeBody: declaration(".notice-body", "flex-basis"),
      row: [declaration(row, "display"), columnGap(row) > 0],
    }).toEqual({ detail: ["flex", "wrap", true], fullRows: "100%", noticeBody: "100%", row: ["flex", true] });
  });

  const listGlassOverBlack = LIST_GLASS.panelRgb.map((value) => value * LIST_GLASS.panelAlpha);
  const channel = (value: number): number => {
    const unit = value / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  };
  const luminanceOf = (rgb: readonly number[]): number => 0.2126 * channel(rgb[0] ?? 0) + 0.7152 * channel(rgb[1] ?? 0) + 0.0722 * channel(rgb[2] ?? 0);
  const contrastOf = (a: readonly number[], b: readonly number[]): number =>
    (Math.max(luminanceOf(a), luminanceOf(b)) + 0.05) / (Math.min(luminanceOf(a), luminanceOf(b)) + 0.05);
  const listValue = (name: string): string | null => declaration("[data-list]", name) ?? declaration(":root", name);
  const resolved = (value: string | null, depth = 0): string | null => {
    const reference = value?.match(/^var\((--[\w-]+)\)$/)?.[1];
    return reference === undefined || depth > 4 ? value : resolved(listValue(reference), depth + 1);
  };
  const rgbaOf = (value: string | null): readonly number[] | null => {
    const hex = value?.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    if (hex) return [...hex.slice(1, 4).map((part) => Number.parseInt(part, 16)), 1];
    const parts = value?.match(/^rgba?\(([^)]+)\)$/)?.[1]?.split(",").map((part) => Number.parseFloat(part));
    return parts === undefined ? null : [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
  };
  const blendOver = (color: readonly number[], under: readonly number[]): readonly number[] =>
    [0, 1, 2].map((index) => (color[index] ?? 0) * (color[3] ?? 1) + (under[index] ?? 0) * (1 - (color[3] ?? 1)));

  it("th-list-glass: [data-list] の中で副次の文字に効く --ink-muted も、黒の上に重ねたパネルの背景とのコントラスト比が minContrastOverBlack 以上", () => {
    const muted = rgbaOf(resolved(listValue("--ink-muted")));
    expect(muted).not.toBeNull();
    expect(contrastOf(blendOver(muted ?? [], listGlassOverBlack), listGlassOverBlack)).toBeGreaterThanOrEqual(LIST_GLASS.minContrastOverBlack);
  });

  it("th-list-glass: 失敗のタスクの状態とエラーの通知の種類は、#c0392b の文字を白に近いピルの背景に載せ、黒の上に重ねたパネルの上のピルとのコントラスト比が minContrastOverBlack 以上", () => {
    const pill = rgbaOf(resolved(declaration(ERROR_LABEL, "background")));
    expect({ color: declaration(ERROR_LABEL, "color"), pill: pill !== null, rounded: declaration(ERROR_LABEL, "border-radius") !== null }).toEqual({
      color: "#c0392b",
      pill: true,
      rounded: true,
    });
    expect(contrastOf(rgbaOf(declaration(ERROR_LABEL, "color")) ?? [], blendOver(pill ?? [], listGlassOverBlack))).toBeGreaterThanOrEqual(LIST_GLASS.minContrastOverBlack);
  });

  it("th-list-glass: --list-* の 4 つが LIST_GLASS の値で、[data-list] の背景は透過・blur 16px、行と選んだ行はその色、文字は --list-ink。settings のパネルは --glass-strong のまま", () => {
    const { panelRgb, panelAlpha, rowAlpha, selectedRgb, selectedAlpha, blurPx, inkRgb, previousPanelAlpha, minContrastOverBlack } = LIST_GLASS;
    const channel = (value: number): number => {
      const unit = value / 255;
      return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (rgb: readonly number[], alpha: number): number =>
      0.2126 * channel((rgb[0] ?? 0) * alpha) + 0.7152 * channel((rgb[1] ?? 0) * alpha) + 0.0722 * channel((rgb[2] ?? 0) * alpha);
    const contrast = (luminance(panelRgb, panelAlpha) + 0.05) / (luminance(inkRgb, 1) + 0.05);
    const rgba = (rgb: readonly number[], alpha: number): string => `rgba(${rgb.join(", ")}, ${alpha})`;
    const rows = LIST_ROWS.split(", ").map((row) => `[data-list] ${row}`).join(", ");
    const selected = LIST_ROWS.split(", ").map((row) => `[data-list] ${row}[aria-pressed="true"]`).join(", ");
    expect({
      variables: ["--list-glass-bg", "--list-row-bg", "--list-selected-bg", "--list-ink"].map((name) => declaration(":root", name)),
      list: [declaration("[data-list]", "background"), declaration("[data-list]", "backdrop-filter"), declaration("[data-list]", "color")],
      rows: declaration(rows, "background"),
      selected: declaration(selected, "background"),
      settings: declaration(PANEL, "background"),
      lighter: panelAlpha < previousPanelAlpha,
      readable: contrast >= minContrastOverBlack,
    }).toEqual({
      variables: [rgba(panelRgb, panelAlpha), rgba([255, 255, 255], rowAlpha), rgba(selectedRgb, selectedAlpha), `rgb(${inkRgb.join(", ")})`],
      list: ["var(--list-glass-bg)", `blur(${blurPx}px)`, "var(--list-ink)"],
      rows: "var(--list-row-bg)",
      selected: "var(--list-selected-bg)",
      settings: "var(--glass-strong)",
      lighter: true,
      readable: true,
    });
  });

  describe("th-hud-css-stage", () => {
    const wide = (selector: string, property: string): string | null => declaration(selector, property, WIDE_QUERY);
    const STAGE_CENTER = "calc(var(--stage-left) + (100vw - var(--stage-left)) / 2)";

    it("768px 以上でペインを開くと、右半分がステージになり、ペインは左半分に収まりランチャーは消える", () => {
      expect({
        stageDefault: declaration(":root", "--stage-left"),
        stageOpen: wide(PANE_OPEN, "--stage-left"),
        canvas: ["top", "bottom", "left", "width"].map((property) => declaration('[data-ui="room-canvas"]', property)),
        pane: ["position", "top", "bottom", "left", "width", "display", "flex-direction", "gap"].map((property) => wide(PANE, property)),
        paneDefault: declaration(PANE, "display"),
        paneClosed: wide(`${PANE_CLOSED} ${PANE}`, "display"),
        launcher: wide(".launcher", "display"),
      }).toEqual({
        stageDefault: "0px",
        stageOpen: "50vw",
        canvas: ["0", "0", "var(--stage-left)", "calc(100vw - var(--stage-left))"],
        pane: ["fixed", "var(--top-edge)", "var(--top-edge)", "var(--top-edge)", "calc(50vw - var(--top-edge) - 8px)", "flex", "column", "8px"],
        paneDefault: "none",
        paneClosed: "none",
        launcher: "none",
      });
    });

    it("767px 以下ではペインと畳むボタンを出さず、最上部の行・吹き出し・要確認のスタックはステージの基準で並ぶ", () => {
      const shown = (selector: string): readonly (string | null)[] => [declaration(selector, "display"), declaration(selector, "display", NARROW_QUERY)];
      expect({
        pane: shown(PANE),
        toggle: shown(PANE_TOGGLE),
        topBarLeft: declaration(TOP_BAR, "left"),
        bubble: [declaration(BUBBLE, "left"), declaration(BUBBLE, "width")],
        stack: [declaration(ITEM_STACK, "left"), wide(ITEM_STACK, "width")],
        stackList: wide(".stack-list", "max-height"),
      }).toEqual({
        pane: ["none", null],
        toggle: ["none", null],
        topBarLeft: "calc(var(--stage-left) + var(--top-edge))",
        bubble: [STAGE_CENTER, "min(490px, calc(100vw - var(--stage-left) - 2 * var(--top-edge)))"],
        stack: [STAGE_CENTER, "min(560px, calc(100vw - var(--stage-left) - 32px))"],
        stackList: "min(22vh, 420px)",
      });
    });

    it("ペインのタブの行・枠・畳むボタンの置き場所と、一覧・詳細の列", () => {
      const tab = `${PANE_TABS} [role="tab"]`;
      expect({
        tabs: ["display", "flex-wrap", "gap", "padding-right", "background", "border", "backdrop-filter"].map((property) => declaration(PANE_TABS, property)),
        selected: [declaration(`${tab}[aria-selected="true"]`, "background"), declaration(`${tab}[aria-selected="true"]`, "color")],
        disabled: declaration(`${tab}:disabled`, "opacity"),
        slot: ["flex", "min-height", "display"].map((property) => declaration(PANE_SLOT, property)),
        toggleDefault: declaration(PANE_TOGGLE, "display"),
        toggleBase: ["position", "z-index", "width", "height", "border-radius", "background"].map((property) => wide(PANE_TOGGLE, property)),
        toggleOpen: ["top", "left"].map((property) => wide(`${PANE_OPEN} ${PANE_TOGGLE}`, property)),
        toggleClosed: ["top", "left"].map((property) => wide(`${PANE_CLOSED} ${PANE_TOGGLE}`, property)),
        cells: [".split-list, .split-detail"].flatMap((selector) => ["min-height", "overflow-y"].map((property) => wide(selector, property))),
      }).toEqual({
        tabs: ["flex", "wrap", "4px", "calc(var(--top-h) + 12px)", "var(--glass-bg)", "1px solid var(--glass-border)", "blur(14px)"],
        selected: ["var(--accent-soft)", "var(--accent)"],
        disabled: "0.45",
        slot: ["1 1 auto", "0", "flex"],
        toggleDefault: "none",
        toggleBase: ["fixed", "31", "var(--top-h)", "var(--top-h)", "50%", "var(--glass-bg)"],
        toggleOpen: ["calc(var(--top-edge) + 6px)", "calc(50vw - 8px - 6px - var(--top-h))"],
        toggleClosed: ["var(--top-edge)", "var(--top-edge)"],
        cells: ["0", "auto"],
      });
    });

    it("ペインを開いた狭めの幅では、最上部の行の寸法が 767px 以下・599px 以下と同じ値になり、天気の文字を隠す", () => {
      const sameAs = (media: string, query: string, names: readonly string[]): readonly (string | null)[] =>
        names.map((name) => (declaration(PANE_OPEN, name, media) === declaration(":root", name, query) ? declaration(":root", name, query) : null));
      expect({
        compact: sameAs(OPEN_COMPACT_QUERY, NARROW_QUERY, COMPACT_VARIABLES),
        tight: sameAs(OPEN_TIGHT_QUERY, TIGHT_QUERY, TIGHT_SHARED_VARIABLES),
        tightPadding: PANE_OPEN_PADDING.map((name) => declaration(PANE_OPEN, name, OPEN_TIGHT_QUERY)),
        tightPillGap: declaration(`${PANE_OPEN} .clock-pill`, "gap", OPEN_TIGHT_QUERY),
        tightWeatherIcon: [`${PANE_OPEN} [${UI_ATTRIBUTE}="weather-widget"] svg`].map((selector) => [
          declaration(selector, "width", OPEN_TIGHT_QUERY),
          declaration(selector, "height", OPEN_TIGHT_QUERY),
        ]),
        weather: declaration(WEATHER_TEXT, "display", OPEN_COMPACT_QUERY),
      }).toEqual({
        compact: COMPACT_VARIABLES.map((name) => declaration(":root", name, NARROW_QUERY)),
        tight: TIGHT_SHARED_VARIABLES.map((name) => declaration(":root", name, TIGHT_QUERY)),
        tightPadding: ["8px", "8px"],
        tightPillGap: "8px",
        tightWeatherIcon: [["18px", "18px"]],
        weather: "none",
      });
      expect(declaration(":root", "--top-h", NARROW_QUERY)).not.toBeNull();
    });
  });

  it("th-css-stagger: メニューの時間と遅延は、契約の値（260ms と 20ms）と同じ", () => {
    const slide = declaration(":root", "--launcher-slide");
    const stagger = declaration(":root", "--launcher-stagger");
    expect([slide, stagger]).toEqual([`${LAUNCHER.slideMs}ms`, `${LAUNCHER.staggerMs}ms`]);
    expect(css).toContain("transition-delay: calc(var(--row) * var(--launcher-stagger))");
  });
});
