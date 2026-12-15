import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { UI_MARKS } from "../../../src/contract/types";
import { expect, ui } from "./room";
import type { Room } from "./room";

export const SHOTS_ENV = "CHARACTER_ROOM_E2E_SHOTS";

const WIDTHS_PX = [1280, 900, 600] as const;
const HEIGHT_PX = 800;
const RESTORE_WIDTH_PX = WIDTHS_PX[0];
const FULLY_OPAQUE = "1";
const FULLY_TRANSPARENT = "0";

export const captureLayouts = async (room: Room, name: string): Promise<void> => {
  const directory = process.env[SHOTS_ENV];
  if (directory === undefined || directory === "") return;
  await mkdir(directory, { recursive: true });
  const { page } = room;
  const handle = page.locator(ui(UI_MARKS.launcherHandle));
  const firstRow = page.locator(ui(UI_MARKS.launcherMenu)).locator('[role="menuitem"]').first();
  const panel = page.locator(ui(UI_MARKS.panel));
  const popover = page.locator(ui(UI_MARKS.weatherPopover));
  const shot = (width: number, view: string): Promise<Buffer> => page.screenshot({ path: join(directory, `${name}-${width}-${view}.png`) });

  for (const width of WIDTHS_PX) {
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

    await handle.click();
    await page.locator(ui(`${UI_MARKS.launcherItemPrefix}schedule`)).click();
    await expect(panel).toBeVisible();
    await expect(firstRow).toHaveCSS("opacity", FULLY_TRANSPARENT);
    await shot(width, "panel");
    await page.locator(ui(UI_MARKS.panelClose)).click();
    await expect(panel).toHaveCount(0);
  }
  await room.resize(RESTORE_WIDTH_PX, HEIGHT_PX);
};
