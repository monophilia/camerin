import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { UI_MARKS } from "../../../src/contract/types";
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

export const shotDirectory = (): string | null => {
  const directory = process.env[SHOTS_ENV];
  return directory === undefined || directory === "" ? null : directory;
};

export const shotNames = (name: string, connected: boolean): readonly string[] =>
  SHOT_WIDTHS_PX.flatMap((width) => (connected ? CONNECTED_VIEWS : LOCAL_VIEWS).map((view) => `${name}-${width}-${view}.png`));

export const captureLayouts = async (room: Room, name: string, connected = false): Promise<readonly string[]> => {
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
  }
  await room.resize(RESTORE_WIDTH_PX, HEIGHT_PX);
  return written;
};
