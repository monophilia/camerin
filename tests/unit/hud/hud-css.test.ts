import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HUD_LAYOUT, LAUNCHER, UI_ATTRIBUTE, UI_MARKS } from "../../../src/contract/types";

const CSS_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "../../../src/renderer/hud/hud.css");

const NARROW_QUERY = `(max-width: ${HUD_LAYOUT.narrowBelowPx - 1}px)`;
const TIGHT_QUERY = `(max-width: ${HUD_LAYOUT.tightBelowPx - 1}px)`;
const TOP_BAR = `[${UI_ATTRIBUTE}="${UI_MARKS.topBar}"]`;
const TODO_BUTTON = `[${UI_ATTRIBUTE}="${UI_MARKS.todoButton}"]`;
const BUBBLE = `[${UI_ATTRIBUTE}="${UI_MARKS.bubble}"]`;
const POPOVER = `[${UI_ATTRIBUTE}="${UI_MARKS.weatherPopover}"]`;
const HANDLE = `[${UI_ATTRIBUTE}="${UI_MARKS.launcherHandle}"]`;
const FAB_BADGE = `${HANDLE} [${UI_ATTRIBUTE}="${UI_MARKS.badge}"]`;
const ITEM_BADGE = `.launcher-item-icon [${UI_ATTRIBUTE}="${UI_MARKS.badge}"]`;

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

  it("th-css-top-bar: 最上部の行の高さは 40px・768px 未満 36px・600px 未満 32px で、行は折り返さず 4 列。時計を下げる規則は無い", () => {
    const { regular, compact, tight } = HUD_LAYOUT.topBar.heightPx;
    const heights = [null, NARROW_QUERY, TIGHT_QUERY].map((media) => declaration(":root", "--top-h", media));
    const nowrap = declaration(TOP_BAR, "white-space") === "nowrap";
    const columns = declaration(TOP_BAR, "grid-template-columns");
    expect({ heights, nowrap, columns, oldShift: css.includes("+ 44px") }).toEqual({
      heights: [`${regular}px`, `${compact}px`, `${tight}px`],
      nowrap: true,
      columns: "minmax(0, 1fr) auto auto minmax(auto, 1fr)",
      oldShift: false,
    });
  });

  it("th-css-top-bar: 行は上端に固定して左右に edgePx、列の間は gapPx。ピル・Todo のボタン・天気は 2・3・4 列目で、天気は右端。吹き出しと詳細は行の下に置く", () => {
    const { edgePx, gapPx, bubbleGapPx } = HUD_LAYOUT.topBar;
    expect({
      position: declaration(TOP_BAR, "position"),
      display: declaration(TOP_BAR, "display"),
      edge: declaration(":root", "--top-edge"),
      gap: declaration(":root", "--top-gap"),
      bubbleGap: declaration(":root", "--bubble-gap"),
      edges: [declaration(TOP_BAR, "top"), declaration(TOP_BAR, "left"), declaration(TOP_BAR, "right")],
      columnGap: declaration(TOP_BAR, "column-gap"),
      columns: [".clock-pill", TODO_BUTTON, ".weather-slot"].map((selector) => declaration(selector, "grid-column")),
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
      edges: ["var(--top-edge)", "var(--top-edge)", "var(--top-edge)"],
      columnGap: "var(--top-gap)",
      columns: ["2", "3", "4"],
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
      "calc(22vh - var(--top-edge) - var(--top-h) - var(--bubble-gap))",
      "auto",
    ]);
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

  it("th-css-stagger: メニューの時間と遅延は、契約の値（260ms と 20ms）と同じ", () => {
    const slide = declaration(":root", "--launcher-slide");
    const stagger = declaration(":root", "--launcher-stagger");
    expect([slide, stagger]).toEqual([`${LAUNCHER.slideMs}ms`, `${LAUNCHER.staggerMs}ms`]);
    expect(css).toContain("transition-delay: calc(var(--row) * var(--launcher-stagger))");
  });
});
