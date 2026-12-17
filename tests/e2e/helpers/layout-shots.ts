import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { FIXED_LINES, HUD_LAYOUT, UI_MARKS } from "../../../src/contract/types";
import type { PanelId } from "../../../src/contract/types";
import { STACK_TOGGLE, closePanel, expandItemStack, openPanel, openTodoPanel } from "./flow";
import { lineCountOf } from "./layout-probe";
import { expect, ui } from "./room";
import type { Bot, Room } from "./room";

export const SHOTS_ENV = "CHARACTER_ROOM_E2E_SHOTS";

export const SHOT_WIDTHS_PX = [1280, 900, 600] as const;

export const LEFT_SPLIT_SHOT_WIDTHS_PX = [1728, 1440, 1280, 1100, 900, 768, 600] as const;

export const MIN_SPEECH_LINES = 5;

const SPEECH_WAIT_MS = 60000;

export type Speech = { readonly text: string; readonly say: (text: string) => Promise<void> };

export type ShotOptions = {
  readonly connected?: boolean;
  readonly split?: boolean;
  readonly stack?: boolean;
  readonly speech?: Speech | null;
  readonly widths?: readonly number[];
};

export const speechOf = (bot: Bot, text: string): Speech => ({
  text,
  say: async (line) => void (await bot.call("speak", { text: line, expression: "happy" })),
});

export const speakOverOpenLine = async (page: Page, openLine: string, speech: Speech): Promise<number> => {
  const bubble = page.locator(ui(UI_MARKS.bubble));
  await expect(bubble).toHaveText(openLine, { timeout: SPEECH_WAIT_MS });
  await speech.say(speech.text);
  await expect(bubble).toHaveText(speech.text, { timeout: SPEECH_WAIT_MS });
  return lineCountOf(page, ui(UI_MARKS.bubble));
};

const HEIGHT_PX = 800;
const TALL_FROM_WIDTH_PX = 1440;
const TALL_HEIGHT_PX = 900;
const RESTORE_WIDTH_PX = 1280;

const heightOf = (width: number): number => (width >= TALL_FROM_WIDTH_PX ? TALL_HEIGHT_PX : HEIGHT_PX);
const FULLY_OPAQUE = "1";
const FULLY_TRANSPARENT = "0";
const SPEECH_TAB: PanelId = "news";
const SPEECH_OPEN_LINE = FIXED_LINES["open-news"].text;

const NARROW_DETAILS = [
  { panel: "news", row: ".news-item", detail: UI_MARKS.newsDetail },
  { panel: "notices", row: ui(UI_MARKS.noticeSelect), detail: UI_MARKS.noticeDetail },
] as const;

const isWide = (width: number): boolean => width >= HUD_LAYOUT.narrowBelowPx;

export const shotDirectory = (): string | null => {
  const directory = process.env[SHOTS_ENV];
  return directory === undefined || directory === "" ? null : directory;
};

const wideViews = ({ connected = false, stack = false }: ShotOptions): readonly string[] => [
  "news",
  "chat",
  ...(connected ? ["notices"] : []),
  "panel",
  "todo",
  "settings",
  "settings-voice",
  "weather",
  ...(stack ? ["stack"] : []),
  "collapsed",
];

const narrowViews = ({ connected = false, split = false }: ShotOptions): readonly string[] => [
  "base",
  "menu",
  "weather",
  "panel",
  "todo",
  ...(connected ? ["chat"] : []),
  "settings",
  "settings-voice",
  ...(split ? NARROW_DETAILS.map(({ panel }) => `${panel}-detail`) : []),
];

export const shotNames = (name: string, options: ShotOptions = {}): readonly string[] => {
  const widths = options.widths ?? SHOT_WIDTHS_PX;
  return [
    ...widths.flatMap((width) => (isWide(width) ? wideViews(options) : narrowViews(options)).map((view) => `${name}-${width}-${view}.png`)),
    ...(options.speech === null || options.speech === undefined ? [] : widths.filter(isWide).map((width) => `${name}-${width}-speech.png`)),
  ];
};

export const captureLayouts = async (room: Room, name: string, options: ShotOptions = {}): Promise<readonly string[]> => {
  const directory = shotDirectory();
  if (directory === null) return [];
  await mkdir(directory, { recursive: true });
  const { connected = false, split = false, stack = false, speech = null, widths = SHOT_WIDTHS_PX } = options;
  const { page } = room;
  const handle = page.locator(ui(UI_MARKS.launcherHandle));
  const firstRow = page.locator(ui(UI_MARKS.launcherMenu)).locator('[role="menuitem"]').first();
  const popover = page.locator(ui(UI_MARKS.weatherPopover));
  const written: string[] = [];

  const shot = async (width: number, view: string): Promise<void> => {
    const path = join(directory, `${name}-${width}-${view}.png`);
    await page.screenshot({ path });
    written.push(path);
  };

  const weatherShot = async (width: number): Promise<void> => {
    await page.locator(ui(UI_MARKS.weatherWidget)).click();
    await expect(popover).toBeVisible();
    await shot(width, "weather");
    await page.keyboard.press("Escape");
    await expect(popover).toBeHidden();
  };

  const settingsShots = async (width: number): Promise<void> => {
    await openPanel(room, "settings");
    await page.locator(ui(`${UI_MARKS.settingsTabPrefix}weather`)).click();
    await shot(width, "settings");
    await page.locator(ui(`${UI_MARKS.settingsTabPrefix}voice`)).click();
    await shot(width, "settings-voice");
  };

  const wideShots = async (width: number): Promise<void> => {
    await openPanel(room, "news");
    await shot(width, "news");
    await openPanel(room, "chat");
    await shot(width, "chat");
    if (connected) {
      await openPanel(room, "notices");
      await shot(width, "notices");
    }
    await openPanel(room, "schedule");
    await shot(width, "panel");
    await openTodoPanel(room);
    await shot(width, "todo");
    await settingsShots(width);
    await weatherShot(width);
    if (stack) {
      await expandItemStack(room);
      await shot(width, "stack");
      await page.locator(ui(STACK_TOGGLE)).click();
      await expect(page.locator(ui(STACK_TOGGLE))).toHaveAttribute("aria-expanded", "false");
    }
    await closePanel(room);
    await shot(width, "collapsed");
  };

  const narrowDetailShot = async (width: number, target: (typeof NARROW_DETAILS)[number]): Promise<void> => {
    const panel = await openPanel(room, target.panel);
    await panel.locator(target.row).first().click();
    await expect(panel.locator(ui(target.detail))).toBeVisible();
    await shot(width, `${target.panel}-detail`);
    await panel.locator(ui(UI_MARKS.splitBack)).click();
    await closePanel(room);
  };

  const narrowShots = async (width: number): Promise<void> => {
    await shot(width, "base");

    await handle.click();
    await expect(firstRow).toHaveCSS("opacity", FULLY_OPAQUE);
    await shot(width, "menu");
    await page.keyboard.press("Escape");
    await expect(firstRow).toHaveCSS("opacity", FULLY_TRANSPARENT);

    await weatherShot(width);

    await openPanel(room, "schedule");
    await shot(width, "panel");
    await closePanel(room);

    await openTodoPanel(room);
    await shot(width, "todo");
    await closePanel(room);

    if (connected) {
      await openPanel(room, "chat");
      await shot(width, "chat");
      await closePanel(room);
    }

    await settingsShots(width);
    await closePanel(room);

    if (split) {
      for (const target of NARROW_DETAILS) await narrowDetailShot(width, target);
    }
  };

  const speechShots = async (): Promise<void> => {
    const wide = widths.filter(isWide);
    const first = wide[0];
    if (first === undefined || speech === null) return;
    await room.resize(first, heightOf(first));
    const panel = await openPanel(room, SPEECH_TAB);
    await expect(panel.locator(ui(UI_MARKS.newsDetail))).toBeVisible();
    expect(await speakOverOpenLine(page, SPEECH_OPEN_LINE, speech)).toBeGreaterThanOrEqual(MIN_SPEECH_LINES);
    for (const width of wide) {
      await room.resize(width, heightOf(width));
      await expect(page.locator(ui(UI_MARKS.bubble))).toHaveText(speech.text);
      await shot(width, "speech");
    }
  };

  for (const width of widths) {
    await room.resize(width, heightOf(width));
    await (isWide(width) ? wideShots(width) : narrowShots(width));
  }
  await speechShots();
  await room.resize(RESTORE_WIDTH_PX, heightOf(RESTORE_WIDTH_PX));
  return written;
};
