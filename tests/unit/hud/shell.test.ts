import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LAUNCHER, ORCA_ONLY_UI, UI_ATTRIBUTE, UI_MARKS } from "../../../src/contract/types";
import type { PanelId } from "../../../src/contract/types";
import { createLauncher } from "../../../src/renderer/hud/launcher";
import { createHudShell } from "../../../src/renderer/hud/shell";

const CSS_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "../../../src/renderer/hud/hud.css");

const selectorOf = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

const textOf = (scope: ParentNode, mark: string): string | null => scope.querySelector(selectorOf(mark))?.textContent ?? null;

const itemMarks = (scope: ParentNode): readonly (string | null)[] =>
  Array.from(scope.querySelectorAll(`[${UI_ATTRIBUTE}^="${UI_MARKS.launcherItemPrefix}"]`), (element) =>
    element.getAttribute(UI_ATTRIBUTE),
  );

const paragraph = (text: string): HTMLElement => {
  const element = document.createElement("p");
  element.append(document.createTextNode(text));
  return element;
};

const pressEscape = (): void => {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
};

const transitionProperties = (css: string): readonly string[] =>
  Array.from(css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(?<![\w-])transition(-property)?\s*:\s*([^;}]+)/g)).flatMap((match) =>
    (match[2] ?? "")
      .split(/,(?![^(]*\))/)
      .map((part) => (match[1] === undefined ? (part.trim().split(/\s+/)[0] ?? "") : part.trim())),
  );

const newRoot = (): HTMLElement => {
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  return root;
};

describe("hud shell", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 9, 5));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("時計と日付が、渡した時刻で出る", () => {
    const root = newRoot();
    const shell = createHudShell(root, () => new Date());
    shell.tick();
    expect([textOf(root, UI_MARKS.clock), textOf(root, UI_MARKS.date)]).toEqual(["09:05", "2026年12月15日（火）"]);
  });

  it("時計と日付は 5 秒ごとに更新される", () => {
    const root = newRoot();
    createHudShell(root, () => new Date());
    vi.setSystemTime(new Date(2026, 11, 16, 9, 6));
    vi.advanceTimersByTime(5000);
    expect([textOf(root, UI_MARKS.clock), textOf(root, UI_MARKS.date)]).toEqual(["09:06", "2026年12月16日（水）"]);
  });

  it("パネルは同時に 1 つだけ開き、Escape で閉じる", () => {
    const root = newRoot();
    const shell = createHudShell(root, () => new Date());
    const first = paragraph("予定の中身");
    const second = paragraph("ニュースの中身");
    shell.openPanel("schedule", [first]);
    shell.openPanel("news", [second]);
    const opened = shell.openedPanel();
    const panelsWhileOpen = root.querySelectorAll(selectorOf(UI_MARKS.panel));
    expect([panelsWhileOpen.length, panelsWhileOpen[0]?.contains(second), root.contains(first)]).toEqual([1, true, false]);
    pressEscape();
    const afterEscape = shell.openedPanel();
    expect([opened, afterEscape]).toEqual(["news", null]);
    expect(root.querySelectorAll(selectorOf(UI_MARKS.panel)).length).toBe(0);
  });

  it("閉じるボタンでパネルが閉じ、閉じた通知が 1 回呼ばれる", () => {
    const root = newRoot();
    const shell = createHudShell(root, () => new Date());
    const onClosed = vi.fn();
    shell.onPanelClosed(onClosed);
    shell.openPanel("weather", [paragraph("天気の中身")]);
    root.querySelector<HTMLElement>(selectorOf(UI_MARKS.panelClose))?.click();
    expect([shell.openedPanel(), onClosed.mock.calls.length]).toEqual([null, 1]);
  });

  it("吹き出しに渡した HTML の文字列は、要素にならず文字として出る", () => {
    const root = newRoot();
    const shell = createHudShell(root, () => new Date());
    shell.setBubble("<img src=x onerror=1>", true);
    expect([root.querySelectorAll("img").length, textOf(root, UI_MARKS.bubble)]).toEqual([0, "<img src=x onerror=1>"]);
  });
});

describe("hud launcher", () => {
  const makeLauncher = () => {
    const root = newRoot();
    const onSelect = vi.fn<(panel: PanelId) => void>();
    const onHide = vi.fn<() => void>();
    const launcher = createLauncher(root, { onSelect, onHide });
    return { root, onSelect, onHide, launcher };
  };

  it("取っ手を押すとランチャーが開き、もう一度押すと閉じる。項目を押すとそのパネルが選ばれる", () => {
    const { root, onSelect } = makeLauncher();
    const handle = root.querySelector<HTMLElement>(selectorOf(UI_MARKS.launcherHandle));
    handle?.click();
    const expandedAfterFirst = handle?.getAttribute("aria-expanded");
    root.querySelector<HTMLElement>(selectorOf(`${UI_MARKS.launcherItemPrefix}schedule`))?.click();
    const selected = onSelect.mock.calls.map(([panel]) => panel);
    handle?.click();
    const expandedAfterSecond = handle?.getAttribute("aria-expanded");
    expect([expandedAfterFirst, expandedAfterSecond, selected]).toEqual(["true", "false", ["schedule"]]);
  });

  it("未接続ではローカルの 5 項目だけ、接続中は Orca の 3 項目も出る", () => {
    const { root, launcher } = makeLauncher();
    launcher.setLink("disconnected");
    const marksWhenDisconnected = itemMarks(root);
    const orcaMarksWhenDisconnected = ORCA_ONLY_UI.filter((mark) => root.querySelector(selectorOf(mark)) !== null);
    launcher.setLink("connected");
    const marksWhenConnected = itemMarks(root);
    expect([marksWhenDisconnected, marksWhenConnected.length]).toEqual([
      ["launcher:schedule", "launcher:news", "launcher:weather", "launcher:login", "launcher:settings"],
      8,
    ]);
    expect(orcaMarksWhenDisconnected).toEqual([]);
  });

  it("通知の項目のバッジは、未読 0 件では出ず、3 件では 3 と出る", () => {
    const { root, launcher } = makeLauncher();
    launcher.setLink("connected");
    const notices = root.querySelector(selectorOf(`${UI_MARKS.launcherItemPrefix}notices`));
    launcher.setBadge("notices", 0);
    const badgeAtZero = notices ? textOf(notices, UI_MARKS.badge) : "項目が無い";
    launcher.setBadge("notices", 3);
    const badgeAtThree = notices ? textOf(notices, UI_MARKS.badge) : "項目が無い";
    expect([badgeAtZero, badgeAtThree]).toEqual([null, "3"]);
  });

  it("ランチャーの「閉じる」を押すと、閉じる操作が呼ばれる", () => {
    const { root, onHide } = makeLauncher();
    root.querySelector<HTMLElement>(selectorOf(UI_MARKS.launcherHide))?.click();
    const hideCalls = onHide.mock.calls.length;
    expect(hideCalls).toBe(1);
  });
});

describe("hud css", () => {
  it("スタイルシートの transition が掛かる属性は transform と opacity だけ", () => {
    const allowed: readonly string[] = LAUNCHER.animatedProperties;
    const properties = transitionProperties(readFileSync(CSS_PATH, "utf8"));
    expect(properties.filter((property) => !allowed.includes(property))).toEqual([]);
    expect(properties).toEqual(expect.arrayContaining([...LAUNCHER.animatedProperties]));
  });
});
