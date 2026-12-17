import { readFile, readdir, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Page } from "@playwright/test";
import { DEFAULT_MODEL_LAYOUT, HUD_LAYOUT, RIG_LAYOUT, SPLIT_PANEL_IDS, STAGE_STATE, UI_MARKS, WINDOW } from "../../src/contract/types";
import type { PanelId, ScheduleItem } from "../../src/contract/types";
import { STACK_TOGGLE, closePanel, expandItemStack, openPanel, openTodoPanel, showRoom, waitForLink } from "./helpers/flow";
import { clipTo, outsideViewport, overlapsAmong, overlapsWith, rectOf, rectsOf, settled } from "./helpers/layout-probe";
import type { Named, Rect } from "./helpers/layout-probe";
import { captureLayouts, shotDirectory, shotNames } from "./helpers/layout-shots";
import { SEED_SETTINGS, STUB_FORECAST, expect, test, ui } from "./helpers/room";
import type { LaunchOptions } from "./helpers/room";
import { SPLIT_SPEECH, SPLIT_STORE } from "./helpers/split-fixture";

type Size = { readonly width: number; readonly height: number };

const TOP_BAR_SIZES: readonly Size[] = [
  { width: 1280, height: 800 },
  { width: 900, height: 800 },
  { width: 600, height: 800 },
  { width: WINDOW.minWidthPx, height: WINDOW.minHeightPx },
];
const BUBBLE_SIZES: readonly Size[] = [
  { width: 1280, height: 800 },
  { width: 600, height: 800 },
];
const BOTTOM_SIZES: readonly Size[] = [
  { width: 1280, height: 800 },
  { width: 900, height: 800 },
  { width: 600, height: 800 },
  { width: WINDOW.minWidthPx, height: WINDOW.minHeightPx },
];

const STAGE_WAIT_MS = 20000;
const SPEECH_WAIT_MS = 15000;
const SHOTS_TIMEOUT_MS = 300000;
const TAURI_CONFIG = join(import.meta.dirname, "..", "..", "src-tauri", "tauri.conf.json");
const CHARACTER_BODY_X_RATIO = 0.5;
const CHARACTER_BODY_Y_RATIO = 0.6;
const LINE_HEIGHT_NORMAL_RATIO = 1.2;
const SCHEDULE_TITLE = "朝のスタンドアップ";
const STUCK_ROWS = ".launcher-item, .launcher-heading";
const CARDS = ".stack-card";

const SCHEDULE: ScheduleItem = { id: "e2e-standup", date: "2026-12-15", time: "09:30", title: SCHEDULE_TITLE, category: "会議", done: false };

type Fit = { readonly scrollWidth: number; readonly clientWidth: number };

type TopBarProbe = {
  readonly pill: Rect | null;
  readonly todo: Rect | null;
  readonly voice: Rect | null;
  readonly weather: Rect | null;
  readonly clock: Fit | null;
  readonly date: Fit | null;
};

const topBarProbe = async (page: Page): Promise<TopBarProbe> => {
  const fit = (selector: string): Promise<Fit | null> =>
    page.evaluate((query) => {
      const element = document.querySelector(query);
      return element === null ? null : { scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
    }, selector);
  return {
    pill: await rectOf(page, ".clock-pill"),
    todo: await rectOf(page, ui(UI_MARKS.todoButton)),
    voice: await rectOf(page, ui(UI_MARKS.voiceToggle)),
    weather: await rectOf(page, ui(UI_MARKS.weatherWidget)),
    clock: await fit(ui(UI_MARKS.clock)),
    date: await fit(ui(UI_MARKS.date)),
  };
};

const topBarHeightAt = (width: number): number => {
  const { regular, compact, tight } = HUD_LAYOUT.topBar.heightPx;
  if (width >= HUD_LAYOUT.narrowBelowPx) return regular;
  return width >= HUD_LAYOUT.tightBelowPx ? compact : tight;
};

const rowViolations = (width: number, probe: TopBarProbe): readonly string[] => {
  const where = `幅 ${width}`;
  const parts: readonly Named[] = [
    ["時刻のピル", probe.pill],
    ["Todo のボタン", probe.todo],
    ["読み上げのボタン", probe.voice],
    ["天気", probe.weather],
  ];
  const present = parts.flatMap(([name, rect]) => (rect === null ? [] : [[name, rect] as const]));
  const expectedHeight = topBarHeightAt(width);
  const [, first] = present[0] ?? ["", null];
  const missing = parts.flatMap(([name, rect]) => (rect === null ? [`${where}: ${name} が無い`] : []));
  const misaligned = present.flatMap(([name, rect]) =>
    first !== null && Math.abs(rect.top - first.top) > 0.5 ? [`${where}: ${name} の上端が揃わない（${rect.top} と ${first.top}）`] : [],
  );
  const heights = present.flatMap(([name, rect]) =>
    Math.abs(rect.height - expectedHeight) > 0.5 ? [`${where}: ${name} の高さが ${rect.height}（期待 ${expectedHeight}）`] : [],
  );
  const fits: readonly (readonly [string, Fit | null])[] = [
    ["時刻", probe.clock],
    ["日付", probe.date],
  ];
  const clipped = fits.flatMap(([name, fit]) => (fit !== null && fit.scrollWidth > fit.clientWidth ? [`${where}: ${name} の文字が欠ける`] : []));
  const adjacent = (left: string, leftRect: Rect | null, right: string, rightRect: Rect | null): readonly string[] =>
    leftRect !== null && rightRect !== null && Math.abs(rightRect.left - leftRect.right - HUD_LAYOUT.topBar.gapPx) > 1
      ? [`${where}: ${left}と${right}が隣り合わない（間 ${rightRect.left - leftRect.right}）`]
      : [];
  const gap = [...adjacent("時刻のピル", probe.pill, "Todo のボタン", probe.todo), ...adjacent("Todo のボタン", probe.todo, "読み上げのボタン", probe.voice)];
  const voiceRound = probe.voice !== null && Math.abs(probe.voice.width - probe.voice.height) > 0.5 ? [`${where}: 読み上げのボタンが円でない（${probe.voice.width}×${probe.voice.height}）`] : [];
  return [...missing, ...misaligned, ...heights, ...clipped, ...gap, ...voiceRound, ...overlapsAmong(where, parts)];
};

type TauriWindowConfig = { readonly minWidth?: number; readonly minHeight?: number };

const minimumSizeViolations = async (): Promise<readonly string[]> => {
  const minimum = [WINDOW.minWidthPx, WINDOW.minHeightPx];
  const config: { readonly app: { readonly windows: readonly TauriWindowConfig[] } } = JSON.parse(await readFile(TAURI_CONFIG, "utf8"));
  const window = config.app.windows[0];
  const found = [window?.minWidth, window?.minHeight];
  return found.join("x") === minimum.join("x") ? [] : [`最小の大きさが ${found.join("x")}（期待 ${minimum.join("x")}）`];
};

const headTopAt = ({ width, height }: Size): number => {
  const framing = width < RIG_LAYOUT.narrowBelowPx ? "chest" : "waist";
  const { heightRatio, widthRatio } = RIG_LAYOUT.front[framing];
  const { refHeight, refWidth, bottomY } = DEFAULT_MODEL_LAYOUT.front[framing];
  const scale = Math.min((height * heightRatio) / refHeight, (width * widthRatio) / refWidth);
  return height - (bottomY - DEFAULT_MODEL_LAYOUT.hit.front.minY) * scale;
};

test("te-top-bar-row: 幅 1280・900・600 と最小の 480×560 で、時刻のピル・Todo のボタン・読み上げのボタン・天気が同じ行の同じ高さに並び、重ならず、時刻の文字が欠けない", async ({
  launchRoom,
}) => {
  const room = await launchRoom();
  const { page } = room;
  await showRoom(room);
  await expect(page.locator(ui(UI_MARKS.weatherWidget))).toContainText(`${STUB_FORECAST.tempC}°C`);

  const violations: string[] = [];
  for (const size of TOP_BAR_SIZES) {
    await room.resize(size.width, size.height);
    violations.push(...rowViolations(size.width, await settled(page, () => topBarProbe(page))));
  }
  violations.push(...(await minimumSizeViolations()));

  expect(violations).toEqual([]);
});

test("te-bubble-above-head: 幅 1280 と 600 で、タップのセリフの吹き出しが最上部の行の下に在り、下端がキャラクターの頭の上端より上に在る", async ({
  launchRoom,
}) => {
  const room = await launchRoom();
  const { page } = room;
  const canvas = page.locator(ui(UI_MARKS.canvas));
  const bubble = page.locator(ui(UI_MARKS.bubble));
  await showRoom(room);
  await expect(canvas).toHaveAttribute(STAGE_STATE.attribute, STAGE_STATE.ready, { timeout: STAGE_WAIT_MS });

  const overlapping: string[] = [];
  for (const size of BUBBLE_SIZES) {
    const where = `幅 ${size.width}`;
    await room.resize(size.width, size.height);
    const before = (await bubble.textContent()) ?? "";
    const bounds = await canvas.boundingBox();
    await canvas.click({ position: { x: (bounds?.width ?? 0) * CHARACTER_BODY_X_RATIO, y: (bounds?.height ?? 0) * CHARACTER_BODY_Y_RATIO } });
    await expect.poll(async () => ((await bubble.textContent()) ?? "") !== before, { timeout: SPEECH_WAIT_MS }).toBe(true);
    await expect(bubble).toBeVisible();
    const bubbleRect = await rectOf(page, ui(UI_MARKS.bubble));
    const topBarRect = await rectOf(page, ui(UI_MARKS.topBar));
    const headTop = headTopAt(size);
    overlapping.push(
      ...(bubbleRect === null ? [`${where}: 吹き出しが無い`] : []),
      ...(bubbleRect !== null && bubbleRect.bottom >= headTop ? [`${where}: 吹き出しの下端 ${bubbleRect.bottom} が頭の上端 ${headTop} に届く`] : []),
      ...(bubbleRect !== null && topBarRect !== null && Math.abs(bubbleRect.top - topBarRect.bottom - HUD_LAYOUT.topBar.bubbleGapPx) > 1
        ? [`${where}: 吹き出しが最上部の行の ${HUD_LAYOUT.topBar.bubbleGapPx}px 下に無い（${bubbleRect.top - topBarRect.bottom}）`]
        : []),
    );
  }

  expect(overlapping).toEqual([]);
});

type BottomParts = {
  readonly bar: Rect | null;
  readonly stack: Rect | null;
  readonly fab: Rect | null;
  readonly insets: { readonly bar: number; readonly lift: number };
};

const insetsOf = (page: Page): Promise<BottomParts["insets"]> =>
  page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return { bar: Number.parseFloat(style.getPropertyValue("--bar-inset")), lift: Number.parseFloat(style.getPropertyValue("--fab-lift")) };
  });

const bottomParts = async (page: Page): Promise<BottomParts> => ({
  bar: await rectOf(page, ui(UI_MARKS.chatBar)),
  stack: await rectOf(page, ui("item-stack")),
  fab: await rectOf(page, ui(UI_MARKS.launcherHandle)),
  insets: await insetsOf(page),
});

const insetViolations = (where: string, { bar, stack, insets }: BottomParts): readonly string[] => {
  const barInset = bar === null ? 0 : bar.height + HUD_LAYOUT.chatBar.bottomPx + HUD_LAYOUT.chatBar.gapPx;
  const lift = barInset + (stack?.height ?? 0);
  return [
    ...(Math.abs(insets.bar - barInset) > 1 ? [`${where}: --bar-inset が ${insets.bar}（期待 ${barInset}）`] : []),
    ...(Math.abs(insets.lift - lift) > 1 ? [`${where}: --fab-lift が ${insets.lift}（期待 ${lift}）`] : []),
  ];
};

const namedBottom = ({ bar, stack, fab }: BottomParts): readonly Named[] => [
  ["チャット欄", bar],
  ["item スタック", stack],
  ["右下のボタン", fab],
];

const menuViolations = async (page: Page, where: string, parts: BottomParts): Promise<readonly string[]> => {
  const rowsOpaque = (): Promise<boolean> =>
    page.evaluate(() => Array.from(document.querySelectorAll('[data-ui="launcher-menu"] [role="menuitem"]'), (row) => getComputedStyle(row).opacity === "1").every(Boolean));
  await page.locator(ui(UI_MARKS.launcherHandle)).click();
  await expect.poll(rowsOpaque).toBe(true);
  const menu = await settled(page, () => rectOf(page, ui(UI_MARKS.launcherMenu)));
  const rows = await rectsOf(page, STUCK_ROWS);
  await page.keyboard.press("Escape");
  const visible = rows.flatMap((row) => (menu === null ? [] : [clipTo(row, menu)])).filter((row): row is Rect => row !== null);
  return visible.flatMap((row) => overlapsWith(`${where} メニューを開いた時`, ["メニューの項目", row], [["チャット欄", parts.bar], ["item スタック", parts.stack]]));
};

const coveredBar = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const bar = document.querySelector('[data-ui="chat-bar"]')?.getBoundingClientRect();
    if (bar === undefined) return false;
    const top = document.elementFromPoint(bar.left + bar.width / 2, bar.top + bar.height / 2);
    return top?.closest('[data-ui="chat-bar"]') === null;
  });

const panelViolations = async (page: Page, size: Size, id: PanelId, label: string, parts: BottomParts): Promise<readonly string[]> => {
  const where = `幅 ${size.width} ${label}のパネル`;
  const panel = await settled(page, () => rectOf(page, ui(UI_MARKS.panel)));
  const named: readonly Named[] = [
    ["チャット欄", parts.bar],
    ["item スタック", parts.stack],
    ["右下のボタン", parts.fab],
  ];
  const wide = size.width >= HUD_LAYOUT.narrowBelowPx;
  const split = wide && SPLIT_PANEL_IDS.some((splitId) => splitId === id);
  const others = split ? named.filter(([name]) => name !== "item スタック") : wide ? named : named.slice(0, 1);
  const clearance =
    wide && !split && panel !== null && parts.stack !== null && panel.left - parts.stack.right < HUD_LAYOUT.panel.clearancePx - 0.5
      ? [`${where}: スタックの右端とパネルの左端の間が ${panel.left - parts.stack.right}px`]
      : [];
  return [
    ...(panel === null ? [`${where}: パネルが無い`] : []),
    ...outsideViewport(where, [["パネル", panel]], size.width, size.height),
    ...overlapsWith(where, ["パネル", panel], others),
    ...clearance,
    ...(!wide && (await coveredBar(page)) ? [`${where}: チャット欄が幕に覆われる`] : []),
  ];
};

test("te-bottom-no-overlap: 接続中で item スタックが出ている時、幅 1280・900・600 と 480×560 で、チャット欄・item スタック・右下のボタン・メニュー・パネルが重ならず画面の外へ出ない", async ({
  launchRoom,
}) => {
  test.setTimeout(SHOTS_TIMEOUT_MS);
  const room = await launchRoom({ orca: { question: true } });
  const { page } = room;
  await showRoom(room);
  await waitForLink(room);
  await expect(page.locator(CARDS)).toHaveCount(2);

  const overlapping: string[] = [];
  for (const size of BOTTOM_SIZES) {
    const where = `幅 ${size.width}`;
    await room.resize(size.width, size.height);
    const parts = await settled(page, () => bottomParts(page));
    overlapping.push(
      ...overlapsAmong(where, namedBottom(parts)),
      ...outsideViewport(where, namedBottom(parts), size.width, size.height),
      ...insetViolations(where, parts),
      ...(await menuViolations(page, where, parts)),
    );
    await openPanel(room, "chat");
    overlapping.push(...(await panelViolations(page, size, "chat", "チャット", parts)));
    await closePanel(room);
    await openTodoPanel(room);
    overlapping.push(...(await panelViolations(page, size, "todo", "Todo", parts)));
    await closePanel(room);

    await expandItemStack(room);
    const expanded = await settled(page, () => bottomParts(page));
    const opened = `${where} item スタックを開いた時`;
    overlapping.push(
      ...overlapsAmong(opened, namedBottom(expanded)),
      ...outsideViewport(opened, namedBottom(expanded), size.width, size.height),
      ...insetViolations(opened, expanded),
      ...((expanded.stack?.height ?? 0) <= (parts.stack?.height ?? 0) ? [`${opened}: 畳んだ時より高くならない`] : []),
    );
    await page.locator(ui(STACK_TOGGLE)).click();
    await expect(page.locator(ui(STACK_TOGGLE))).toHaveAttribute("aria-expanded", "false");
  }

  expect(overlapping).toEqual([]);
});

test("te-schedule-title: 幅 1280 で、予定「朝のスタンドアップ」の題が 2 行以内に収まる", async ({ launchRoom }) => {
  const room = await launchRoom({ store: { schedule: [SCHEDULE] } });
  await showRoom(room);
  await room.resize(1280, 800);
  const panel = await openPanel(room, "schedule");
  const title = panel.locator(".schedule-title", { hasText: SCHEDULE_TITLE });
  await expect(title).toBeVisible();

  const titleLines: number = await title.evaluate((element, normalRatio) => {
    const style = getComputedStyle(element);
    const lineHeight = Number.parseFloat(style.lineHeight);
    const linePx = Number.isNaN(lineHeight) ? Number.parseFloat(style.fontSize) * normalRatio : lineHeight;
    return Math.round(element.getBoundingClientRect().height / linePx);
  }, LINE_HEIGHT_NORMAL_RATIO);

  expect(titleLines).toBeLessThanOrEqual(2);
});

type Scene = { readonly name: string; readonly connected: boolean; readonly split: boolean; readonly options: LaunchOptions };

const SCENES: readonly Scene[] = [
  { name: "layout-local", connected: false, split: false, options: {} },
  { name: "layout-orca", connected: true, split: true, options: { orca: { question: true }, store: { ...SPLIT_STORE, settings: { ...SEED_SETTINGS, mcp: { enabled: true } } } } },
];

test("te-shots: CHARACTER_ROOM_E2E_SHOTS が在る時、幅 1280・900・600 で、基本・メニュー・天気・予定・Todo・チャット・設定の画面と、接続中の 2 ペインのニュース・通知（幅 600 はその詳細）を、幅 1440・1728 では 2 行以上のセリフを出した 2 ペインのニュース・通知を、そのフォルダへ撮る（無い時は撮らない）", async ({
  launchRoom,
  connectBot,
}) => {
  test.setTimeout(SHOTS_TIMEOUT_MS);
  const directory = shotDirectory();
  const scenes = directory === null ? SCENES.slice(0, 1) : SCENES;
  const expectedShots = directory === null ? [] : scenes.flatMap((scene) => shotNames(scene.name, scene.connected, scene.split));

  const written: string[] = [];
  for (const scene of scenes) {
    const room = await launchRoom(scene.options);
    await showRoom(room);
    if (scene.connected) await waitForLink(room);
    const bot = scene.split && directory !== null ? await connectBot(room.relayPort, await room.readToken()) : null;
    const speech = bot === null ? null : { text: SPLIT_SPEECH, say: async (text: string) => void (await bot.call("speak", { text, expression: "happy" })) };
    written.push(...(await captureLayouts(room, scene.name, scene.connected, scene.split, speech)));
    await room.close();
  }

  expect(written.length).toBe(expectedShots.length);
  expect(written.map((path) => basename(path))).toEqual(expectedShots);
  const sizes = await Promise.all(written.map(async (path) => (await stat(path)).size));
  expect(sizes.every((size) => size > 0)).toBe(true);
  expect(directory === null ? [] : (await readdir(directory)).filter((name) => expectedShots.includes(name)).toSorted()).toEqual(expectedShots.toSorted());
});
