import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HUD_LAYOUT, LAUNCHER_SECTIONS, ORCA_ONLY_UI, PANEL_IDS, UI_ATTRIBUTE, UI_MARKS, UI_MESSAGES, WEATHER_ICONS } from "../../../src/contract/types";
import type { PanelId } from "../../../src/contract/types";
import { createIcon } from "../../../src/renderer/hud/icons";
import { createLauncher } from "../../../src/renderer/hud/launcher";
import { createHudShell } from "../../../src/renderer/hud/shell";

const selectorOf = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

const itemMark = (panel: PanelId): string => `${UI_MARKS.launcherItemPrefix}${panel}`;

const textOf = (scope: ParentNode, mark: string): string | null => scope.querySelector(selectorOf(mark))?.textContent ?? null;

const textsOf = (scope: ParentNode, mark: string): readonly (string | null)[] =>
  Array.from(scope.querySelectorAll(selectorOf(mark)), (element) => element.textContent);

const itemMarks = (scope: ParentNode): readonly (string | null)[] =>
  Array.from(scope.querySelectorAll(`[${UI_ATTRIBUTE}^="${UI_MARKS.launcherItemPrefix}"]`), (element) =>
    element.getAttribute(UI_ATTRIBUTE),
  );

const paragraph = (text: string): HTMLElement => {
  const element = document.createElement("p");
  element.append(document.createTextNode(text));
  return element;
};

const pressKey = (init: KeyboardEventInit): void => {
  document.dispatchEvent(new KeyboardEvent("keydown", init));
};

const pressEscape = (): void => {
  pressKey({ key: "Escape" });
};

const click = (scope: ParentNode, mark: string): void => {
  scope.querySelector<HTMLElement>(selectorOf(mark))?.click();
};

const focusedMark = (): string | null => document.activeElement?.getAttribute(UI_ATTRIBUTE) ?? null;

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

  it("th-top-bar-structure: 最上部の行の中に、時刻のピル・Todo のボタン・読み上げのボタン・天気の置き場がこの順に在り、吹き出しは行の外に在る", () => {
    const root = newRoot();
    const shell = createHudShell(root, () => new Date());
    const bar = root.querySelector(selectorOf(UI_MARKS.topBar));
    const bubble = root.querySelector(selectorOf(UI_MARKS.bubble));
    expect(Array.from(bar?.children ?? [], (child) => child.getAttribute(UI_ATTRIBUTE) ?? child.className)).toEqual([
      "clock-pill",
      "todo-button",
      "voice-toggle",
      "weather-slot",
    ]);
    expect({
      clockAndDateInPill: [UI_MARKS.clock, UI_MARKS.date].map((mark) => bar?.querySelector(`.clock-pill ${selectorOf(mark)}`) instanceof HTMLElement),
      slotIsShellSlot: bar?.lastElementChild === shell.weatherSlot,
      bubbleOutsideBar: bubble instanceof HTMLElement && bar?.contains(bubble) === false,
      bubbleBelowBar: bar?.nextElementSibling === bubble,
    }).toEqual({ clockAndDateInPill: [true, true], slotIsShellSlot: true, bubbleOutsideBar: true, bubbleBelowBar: true });
  });

  it("th-top-bar-date: 日付は幅 768 で長い形、767 で短い形に替わり、時刻はどちらでも欠けない", () => {
    const root = newRoot();
    const shell = createHudShell(root, () => new Date());
    const readAt = (width: number): { readonly date: string | null; readonly time: string | null } => {
      shell.setWidth(width);
      return { date: textOf(root, UI_MARKS.date), time: textOf(root, UI_MARKS.clock) };
    };
    const wide = readAt(HUD_LAYOUT.narrowBelowPx);
    const narrow = readAt(HUD_LAYOUT.narrowBelowPx - 1);
    shell.tick();
    const narrowAfterTick = textOf(root, UI_MARKS.date);
    const wideAgain = readAt(HUD_LAYOUT.narrowBelowPx);
    expect([wide.date, narrow.date, wide.time, narrow.time]).toEqual(["2026年12月15日（火）", "12/15（火）", "09:05", "09:05"]);
    expect([narrowAfterTick, wideAgain.date]).toEqual(["12/15（火）", "2026年12月15日（火）"]);
  });

  it("th-todo-button: Todo のボタンを押すと onTodoToggle が呼ばれ、todo のパネルを開いている間だけ aria-pressed が true。未接続でもボタンは DOM に在る", () => {
    const root = newRoot();
    const shell = createHudShell(root, () => new Date());
    const onToggle = vi.fn<() => void>();
    shell.onTodoToggle(onToggle);
    const button = root.querySelector<HTMLElement>(selectorOf(UI_MARKS.todoButton));
    const pressedNow = (): string | null => button?.getAttribute("aria-pressed") ?? null;
    const initial = pressedNow();
    button?.click();
    const toggled = onToggle.mock.calls.length;
    shell.openPanel("todo", [paragraph("Todo の中身")]);
    const whileTodoOpen = pressedNow();
    shell.openPanel("schedule", [paragraph("予定の中身")]);
    const whileOtherOpen = pressedNow();
    shell.openPanel("todo", [paragraph("Todo の中身")]);
    pressEscape();
    const afterEscape = pressedNow();
    const disconnected = document.createElement("div");
    createHudShell(disconnected, () => new Date());
    expect({
      toggled,
      pressed: whileTodoOpen,
      present: disconnected.querySelector("[data-ui=todo-button]") !== null,
    }).toEqual({ toggled: 1, pressed: "true", present: true });
    expect({
      initial,
      whileOtherOpen,
      afterEscape,
      label: button?.getAttribute("aria-label"),
      icons: button?.querySelectorAll("svg").length,
    }).toEqual({ initial: "false", whileOtherOpen: "false", afterEscape: "false", label: UI_MESSAGES.todoButton, icons: 1 });
  });

  it("th-voice-toggle: 読み上げのボタンは setVoiceEnabled の値を aria-pressed と aria-label に出し、ON と OFF で違うアイコンを出す。押すと onVoiceToggle が呼ばれ、未接続でも DOM に在る", () => {
    const root = newRoot();
    const shell = createHudShell(root, () => new Date());
    const onToggle = vi.fn<() => void>();
    shell.onVoiceToggle(onToggle);
    const button = root.querySelector<HTMLElement>(selectorOf(UI_MARKS.voiceToggle));
    const read = () => ({
      pressed: button?.getAttribute("aria-pressed") ?? null,
      label: button?.getAttribute("aria-label") ?? null,
      icon: button?.querySelector("svg")?.innerHTML ?? null,
      icons: button?.querySelectorAll("svg").length ?? 0,
    });
    shell.setVoiceEnabled(true);
    const on = read();
    shell.setVoiceEnabled(false);
    const off = read();
    button?.click();
    expect({ on: { ...on, icon: null }, off: { ...off, icon: null } }).toEqual({
      on: { pressed: "true", label: UI_MESSAGES.voiceToggleOn, icon: null, icons: 1 },
      off: { pressed: "false", label: UI_MESSAGES.voiceToggleOff, icon: null, icons: 1 },
    });
    expect({ iconsDiffer: on.icon !== off.icon, toggled: onToggle.mock.calls.length, type: button?.getAttribute("type") }).toEqual({
      iconsDiffer: true,
      toggled: 1,
      type: "button",
    });
  });

  it("th-panel-heading: 見出しの要素を渡すと h2 の代わりにそれを置き、閉じるボタンは右端に残る。渡さないパネルは h2 のまま", () => {
    const root = newRoot();
    const shell = createHudShell(root, () => new Date());
    const tabs = document.createElement("div");
    tabs.setAttribute("role", "tablist");
    shell.openPanel("settings", [paragraph("設定の中身")], tabs);
    const header = root.querySelector(".panel-header");
    const settings = {
      children: Array.from(header?.children ?? [], (child) => child.getAttribute("role") ?? child.getAttribute(UI_ATTRIBUTE)),
      label: root.querySelector(selectorOf(UI_MARKS.panel))?.getAttribute("aria-label"),
    };
    shell.openPanel("schedule", [paragraph("予定の中身")]);
    const schedule = Array.from(root.querySelector(".panel-header")?.children ?? [], (child) => child.tagName.toLowerCase());
    expect({ settings, schedule }).toEqual({
      settings: { children: ["tablist", UI_MARKS.panelClose], label: "設定" },
      schedule: ["h2", "button"],
    });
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
    shell.openPanel("settings", [paragraph("設定の中身")]);
    root.querySelector<HTMLElement>(selectorOf(UI_MARKS.panelClose))?.click();
    expect([shell.openedPanel(), onClosed.mock.calls.length]).toEqual([null, 1]);
  });

  it("th-shell-backdrop: パネルを開いている間だけパネルの幕が在り、幕を押すとパネルが閉じる", () => {
    const root = newRoot();
    const shell = createHudShell(root, () => new Date());
    const backdrops = (): number => root.querySelectorAll(selectorOf(UI_MARKS.panelBackdrop)).length;
    shell.openPanel("schedule", [paragraph("予定の中身")]);
    const whileOpen = backdrops();
    click(root, UI_MARKS.panelBackdrop);
    const afterClick = shell.openedPanel();
    const afterClose = backdrops();
    expect({ whileOpen, afterClick, afterClose }).toEqual({ whileOpen: 1, afterClick: null, afterClose: 0 });
  });

  it("th-shell-dock: dock を渡すと枠が dock の中に region として入り、幕と閉じるボタンが無く、Escape で閉じない。dock を渡さなければ幕と閉じるボタンが在り Escape で閉じる", () => {
    const root = newRoot();
    const shell = createHudShell(root, () => new Date());
    const dock = document.createElement("div");
    root.append(dock);
    const onClosed = vi.fn();
    shell.onPanelClosed(onClosed);
    shell.openPanel("news", [paragraph("ニュースの中身")], null, dock);
    const frame = dock.querySelector(selectorOf(UI_MARKS.panel));
    const docked = {
      inDock: frame instanceof HTMLElement,
      role: frame?.getAttribute("role") ?? null,
      docked: frame?.getAttribute("data-docked") ?? null,
      panel: frame?.getAttribute("data-panel") ?? null,
      split: frame?.getAttribute("data-split") ?? null,
      backdrops: root.querySelectorAll(selectorOf(UI_MARKS.panelBackdrop)).length,
      closeButtons: root.querySelectorAll(selectorOf(UI_MARKS.panelClose)).length,
    };
    pressEscape();
    const afterEscape = shell.openedPanel();
    shell.openPanel("chat", [paragraph("チャットの中身")], null, dock);
    const replaced = dock.querySelectorAll(selectorOf(UI_MARKS.panel)).length;
    shell.closePanel();
    const afterClose = { frames: root.querySelectorAll(selectorOf(UI_MARKS.panel)).length, opened: shell.openedPanel(), closed: onClosed.mock.calls.length };
    expect(docked).toEqual({ inDock: true, role: "region", docked: "true", panel: "news", split: "true", backdrops: 0, closeButtons: 0 });
    expect({ afterEscape, replaced, afterClose }).toEqual({ afterEscape: "news", replaced: 1, afterClose: { frames: 0, opened: null, closed: 1 } });
    shell.openPanel("news", [paragraph("ニュースの中身")]);
    const sheet = {
      role: root.querySelector(selectorOf(UI_MARKS.panel))?.getAttribute("role") ?? null,
      docked: root.querySelector(selectorOf(UI_MARKS.panel))?.hasAttribute("data-docked") ?? null,
      backdrops: root.querySelectorAll(selectorOf(UI_MARKS.panelBackdrop)).length,
      closeButtons: root.querySelectorAll(selectorOf(UI_MARKS.panelClose)).length,
    };
    pressEscape();
    expect({ sheet, afterEscape: shell.openedPanel() }).toEqual({ sheet: { role: "dialog", docked: false, backdrops: 1, closeButtons: 1 }, afterEscape: null });
  });

  it("th-launcher-esc-ime:IME の変換中の Esc では、メニューもパネルも閉じない", () => {
    const root = newRoot();
    const shell = createHudShell(root, () => new Date());
    const launcher = createLauncher(root, { onSelect: vi.fn(), onOpen: vi.fn() });
    click(root, UI_MARKS.launcherHandle);
    shell.openPanel("schedule", [paragraph("予定の中身")]);
    pressKey({ key: "Escape", isComposing: true });
    expect([launcher.isOpen(), shell.openedPanel()]).toEqual([true, "schedule"]);
  });

  it("吹き出しに渡した HTML の文字列は、要素にならず文字として出る", () => {
    const root = newRoot();
    const shell = createHudShell(root, () => new Date());
    shell.setBubble("<img src=x onerror=1>", true);
    expect([root.querySelectorAll("img").length, textOf(root, UI_MARKS.bubble)]).toEqual([0, "<img src=x onerror=1>"]);
  });

  it("th-split-frame: パネルの枠に data-panel が付き、チャットは data-list と data-split、設定はどちらも無く、予定は data-list だけ", () => {
    const root = newRoot();
    const shell = createHudShell(root, () => new Date());
    const frameOf = (panel: PanelId): readonly (string | null)[] => {
      shell.openPanel(panel, [paragraph("本文")]);
      const frame = root.querySelector(selectorOf(UI_MARKS.panel));
      return [frame?.getAttribute("data-panel") ?? null, frame?.getAttribute("data-list") ?? null, frame?.getAttribute("data-split") ?? null];
    };
    const chat = frameOf("chat");
    const settings = frameOf("settings");
    const schedule = frameOf("schedule");
    const structure = Array.from(root.querySelector(selectorOf(UI_MARKS.panel))?.children ?? [], (child) => child.className);
    expect({ chat, settings, schedule, structure }).toEqual({
      chat: ["chat", "true", "true"],
      settings: ["settings", null, null],
      schedule: ["schedule", "true", null],
      structure: ["panel-header", "panel-body"],
    });
  });
});

describe("hud launcher", () => {
  const makeLauncher = () => {
    const root = newRoot();
    const onSelect = vi.fn<(panel: PanelId) => void>();
    const onOpen = vi.fn<() => void>();
    const launcher = createLauncher(root, { onSelect, onOpen });
    return { root, onSelect, onOpen, launcher };
  };

  const menuOf = (root: ParentNode): HTMLElement | null => root.querySelector<HTMLElement>(selectorOf(UI_MARKS.launcherMenu));

  const handleOf = (root: ParentNode): HTMLElement | null => root.querySelector<HTMLElement>(selectorOf(UI_MARKS.launcherHandle));

  it("th-launcher-ids: メニューの項目は、接続中は 予定・ニュース・設定・タスク・通知・チャット、未接続は 予定・ニュース・設定 で、Todo は無い", () => {
    const { root, launcher } = makeLauncher();
    const labels = (): readonly (string | null)[] => Array.from(root.querySelectorAll(".launcher-item-label"), (label) => label.textContent);
    const disconnected = labels();
    launcher.setLink("connected");
    const connected = labels();
    expect([connected, disconnected]).toEqual([["予定", "ニュース", "設定", "タスク", "通知", "チャット"], ["予定", "ニュース", "設定"]]);
    expect(root.querySelector(selectorOf(itemMark("todo")))).toBeNull();
  });

  it("th-launcher-items: 未接続では 予定・ニュース・設定 の 3 項目、接続中は タスク・通知・チャット を足した 6 項目で、天気とログインと「閉じる」は無い", () => {
    const { root, launcher } = makeLauncher();
    const disconnected = itemMarks(root);
    launcher.setLink("connected");
    const connected = itemMarks(root).length;
    const removed = ["launcher:weather", "launcher:login", "launcher-hide"].flatMap((mark) => [...root.querySelectorAll(selectorOf(mark))]).length;
    expect({ disconnected, connected, removed }).toEqual({
      disconnected: ["launcher:schedule", "launcher:news", "launcher:settings"],
      connected: 6,
      removed: 0,
    });
  });

  it("th-launcher-orca-hidden: 接続中に未読が在っても、未接続にすると Orca の見出し・項目・バッジが DOM から無くなる", () => {
    const { root, launcher } = makeLauncher();
    launcher.setLink("connected");
    launcher.setBadge(3);
    launcher.setLink("disconnected");
    const badges = root.querySelectorAll(selectorOf(UI_MARKS.badge)).length;
    expect(ORCA_ONLY_UI.flatMap((mark) => [...root.querySelectorAll(selectorOf(mark))]).length + badges).toBe(0);
    expect(root.textContent).not.toContain(LAUNCHER_SECTIONS.orca);
  });

  it("th-launcher-open: ボタンを押すとメニューが開き、aria-expanded が true になり、行にボタンに近い順の番号が入る", () => {
    const { root, onOpen } = makeLauncher();
    click(root, UI_MARKS.launcherHandle);
    const menu = menuOf(root);
    const rows = Array.from(root.querySelectorAll<HTMLElement>(`[${UI_ATTRIBUTE}^="${UI_MARKS.launcherItemPrefix}"]`), (item) =>
      item.style.getPropertyValue("--row"),
    );
    expect({ expanded: handleOf(root)?.getAttribute("aria-expanded"), inert: menu?.inert, rows }).toEqual({
      expanded: "true",
      inert: false,
      rows: ["2", "1", "0"],
    });
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("th-launcher-close: 幕のクリック、Esc、項目の選択、ボタンの再クリックのどれでも閉じる", () => {
    const closedAfter = (action: (root: HTMLElement) => void): boolean => {
      const { root } = makeLauncher();
      click(root, UI_MARKS.launcherHandle);
      action(root);
      return handleOf(root)?.getAttribute("aria-expanded") === "false" && menuOf(root)?.inert === true;
    };
    const closedBy = {
      backdrop: closedAfter((root) => click(root, UI_MARKS.launcherBackdrop)),
      escape: closedAfter(() => pressEscape()),
      select: closedAfter((root) => click(root, itemMark("schedule"))),
      toggle: closedAfter((root) => click(root, UI_MARKS.launcherHandle)),
    };
    expect(closedBy).toEqual({ backdrop: true, escape: true, select: true, toggle: true });
  });

  it("th-launcher-focus: 閉じている間はメニューが inert で、開くと先頭の項目へ、Esc で閉じるとボタンへフォーカスが移る", () => {
    const { root } = makeLauncher();
    const inertWhenClosed = menuOf(root)?.inert;
    click(root, UI_MARKS.launcherHandle);
    const focusOnOpen = focusedMark();
    pressEscape();
    const focusOnEscape = focusedMark();
    expect({ inertWhenClosed, focusOnOpen, focusOnEscape }).toEqual({
      inertWhenClosed: true,
      focusOnOpen: "launcher:schedule",
      focusOnEscape: "launcher-handle",
    });
  });

  it("th-launcher-focus: 項目を選んで閉じると、ボタンへフォーカスが移る", () => {
    const { root } = makeLauncher();
    click(root, UI_MARKS.launcherHandle);
    const focusOnOpen = focusedMark();
    click(root, itemMark("schedule"));
    expect({ focusOnOpen, focusOnSelect: focusedMark() }).toEqual({
      focusOnOpen: "launcher:schedule",
      focusOnSelect: "launcher-handle",
    });
  });

  it("th-launcher-focus: 幕のクリックとボタンの再クリックで閉じても、ボタンへフォーカスが移る", () => {
    const focusAfter = (action: (root: HTMLElement) => void): string | null => {
      const { root } = makeLauncher();
      click(root, UI_MARKS.launcherHandle);
      action(root);
      return focusedMark();
    };
    expect({
      backdrop: focusAfter((root) => click(root, UI_MARKS.launcherBackdrop)),
      toggle: focusAfter((root) => click(root, UI_MARKS.launcherHandle)),
    }).toEqual({ backdrop: "launcher-handle", toggle: "launcher-handle" });
  });

  it("公開の close() はメニューを閉じるが、フォーカスは動かさない", () => {
    const { root, launcher } = makeLauncher();
    const elsewhere = document.createElement("button");
    root.append(elsewhere);
    click(root, UI_MARKS.launcherHandle);
    elsewhere.focus();
    launcher.close();
    expect({ open: launcher.isOpen(), focusKept: document.activeElement === elsewhere }).toEqual({ open: false, focusKept: true });
  });

  it("th-launcher-badge: 未読が 0 件ならバッジは無く、3 件ならボタンに 3 と通知の項目に点、10 件ならボタンに 9+。未接続にすると消える", () => {
    const { root, launcher } = makeLauncher();
    launcher.setLink("connected");
    const badges = (): readonly (string | null)[] => {
      const handle = handleOf(root);
      const notices = root.querySelector(selectorOf(itemMark("notices")));
      return [...(handle ? textsOf(handle, UI_MARKS.badge) : []), ...(notices ? textsOf(notices, UI_MARKS.badge) : [])];
    };
    launcher.setBadge(0);
    const zero = badges();
    launcher.setBadge(3);
    const three = badges();
    launcher.setBadge(10);
    const ten = badges();
    launcher.setLink("disconnected");
    const afterDisconnect = badges();
    expect([zero, three, ten, afterDisconnect]).toEqual([[], ["3", ""], ["9+", ""], []]);
  });

  it("th-launcher-select: 項目を選ぶと、そのパネルの id を知らせる", () => {
    const { root, onSelect } = makeLauncher();
    click(root, UI_MARKS.launcherHandle);
    click(root, itemMark("news"));
    const selected = onSelect.mock.calls.map(([panel]) => panel);
    expect(selected).toEqual(["news"]);
  });
});

describe("hud icons", () => {
  it("th-icons: 7 つのパネルと 12 個の天気と、送信・完了などのアイコンは、どれも図形を 1 つ以上持ち、絵文字を含まない SVG になる", () => {
    const names = [...PANEL_IDS, ...WEATHER_ICONS, "menu", "close", "refresh", "send", "check", "voice-on", "voice-off"] as const;
    const icons = names.map((name) => ({ name, svg: createIcon(document, name) }));
    const empty = icons.filter(({ svg }) => svg.querySelectorAll("path, circle, line").length === 0).map(({ name }) => name);
    const styled = icons.filter(({ svg }) => svg.hasAttribute("style") || svg.querySelector("[style]") !== null).map(({ name }) => name);
    const pictographic = icons.filter(({ svg }) => /\p{Extended_Pictographic}/u.test(svg.outerHTML)).map(({ name }) => name);
    expect(empty).toEqual([]);
    expect(styled).toEqual([]);
    expect(pictographic).toEqual([]);
  });
});
