import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { HUD_LAYOUT, UI_MARKS } from "../../../src/contract/types";
import type { PanelId } from "../../../src/contract/types";
import { closePanel, openPanel, openTodoPanel } from "./flow";
import { expect, ui } from "./room";
import type { Room } from "./room";

export const SHOTS_ENV = "CHARACTER_ROOM_E2E_SHOTS";

export const SHOT_WIDTHS_PX = [1280, 900, 600] as const;

const HEIGHT_PX = 800;
const RESTORE_WIDTH_PX = SHOT_WIDTHS_PX[0];
const FULLY_OPAQUE = "1";
const FULLY_TRANSPARENT = "0";

const LOCAL_VIEWS = ["base", "menu", "weather", "panel", "todo", "settings", "settings-voice"] as const;
const CONNECTED_VIEWS = ["base", "menu", "weather", "panel", "todo", "chat", "settings", "settings-voice"] as const;

type SplitShot = { readonly panel: PanelId; readonly row: string; readonly detail: string };

const SPLIT_SHOTS: readonly SplitShot[] = [
  { panel: "news", row: ".news-item", detail: UI_MARKS.newsDetail },
  { panel: "notices", row: ui(UI_MARKS.noticeSelect), detail: UI_MARKS.noticeDetail },
];

const isWide = (width: number): boolean => width >= HUD_LAYOUT.narrowBelowPx;

const splitViewOf = (width: number, { panel }: SplitShot): string => (isWide(width) ? panel : `${panel}-detail`);

export const shotDirectory = (): string | null => {
  const directory = process.env[SHOTS_ENV];
  return directory === undefined || directory === "" ? null : directory;
};

export const shotNames = (name: string, connected: boolean, split = false): readonly string[] =>
  SHOT_WIDTHS_PX.flatMap((width) =>
    [...(connected ? CONNECTED_VIEWS : LOCAL_VIEWS), ...(split ? SPLIT_SHOTS.map((target) => splitViewOf(width, target)) : [])].map(
      (view) => `${name}-${width}-${view}.png`,
    ),
  );

export const captureLayouts = async (room: Room, name: string, connected = false, split = false): Promise<readonly string[]> => {
  const directory = shotDirectory();
  if (directory === null) return [];
  await mkdir(directory, { recursive: true });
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

  const splitShot = async (width: number, target: SplitShot): Promise<void> => {
    const panel = await openPanel(room, target.panel);
    const back = panel.locator(ui(UI_MARKS.splitBack));
    if (!isWide(width)) await panel.locator(target.row).first().click();
    await expect(panel.locator(ui(target.detail))).toBeVisible();
    await shot(width, splitViewOf(width, target));
    if (!isWide(width)) await back.click();
    await closePanel(room);
  };

  for (const width of SHOT_WIDTHS_PX) {
    await room.resize(width, HEIGHT_PX);
    await shot(width, "base");

    await handle.click();
    await expect(firstRow).toHaveCSS("opacity", FULLY_OPAQUE);
    await shot(width, "menu");
    await page.keyboard.press("Escape");
    await expect(firstRow).toHaveCSS("opacity", FULLY_TRANSPARENT);

    await page.locator(ui(UI_MARKS.weatherWidget)).click();
    await expect(popover).toBeVisible();
    await shot(width, "weather");
    await page.keyboard.press("Escape");
    await expect(popover).toBeHidden();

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

    await openPanel(room, "settings");
    await page.locator(ui(`${UI_MARKS.settingsTabPrefix}weather`)).click();
    await shot(width, "settings");
    await page.locator(ui(`${UI_MARKS.settingsTabPrefix}voice`)).click();
    await shot(width, "settings-voice");
    await closePanel(room);

    if (split) {
      for (const target of SPLIT_SHOTS) await splitShot(width, target);
    }
  }
  await room.resize(RESTORE_WIDTH_PX, HEIGHT_PX);
  return written;
};
