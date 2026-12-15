import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HUD_LAYOUT, LAUNCHER, UI_ATTRIBUTE, UI_MARKS } from "../../../src/contract/types";

const CSS_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "../../../src/renderer/hud/hud.css");

const NARROW_QUERY = `(max-width: ${HUD_LAYOUT.narrowBelowPx - 1}px)`;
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
