import type { Locator } from "@playwright/test";
import { HUD_LAYOUT, LAUNCHER_ITEMS, UI_MARKS, WINDOW } from "../../../src/contract/types";
import type { PanelId, SettingsTabId } from "../../../src/contract/types";
import { expect, ui } from "./room";
import type { Room } from "./room";

export const LINK_WAIT_MS = 30000;

export const CHAT_BAR_WIDTH_PX = 600;

const FULLY_TRANSPARENT = "0";

export const showRoom = async (room: Room): Promise<void> => {
  const before = await room.windowCalls();
  await room.openManually();
  await expect.poll(room.windowCalls).toEqual({ showWindow: [...before.showWindow, { focus: true }], hideWindow: before.hideWindow });
  await expect(room.page.locator(ui(UI_MARKS.bubble))).not.toHaveText("", { timeout: LINK_WAIT_MS });
};

export const waitForLink = async (room: Room): Promise<void> => {
  const { width, height } = room.page.viewportSize() ?? { width: WINDOW.widthPx, height: WINDOW.heightPx };
  await room.resize(CHAT_BAR_WIDTH_PX, height);
  await expect(room.page.locator(ui(UI_MARKS.chatBar))).toBeVisible({ timeout: LINK_WAIT_MS });
  await room.resize(width, height);
};

const PRIMING_TAB: PanelId = "schedule";
const FALLBACK_PRIMING_TAB: PanelId = "news";

const isWide = (room: Room): boolean => (room.page.viewportSize()?.width ?? WINDOW.widthPx) >= HUD_LAYOUT.narrowBelowPx;

const paneTab = (room: Room, id: PanelId): Locator => room.page.locator(ui(`${UI_MARKS.paneTabPrefix}${id}`));

export const openPane = async (room: Room): Promise<void> => {
  const toggle = room.page.locator(ui(UI_MARKS.paneToggle));
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
};

const openInPane = async (room: Room, id: PanelId): Promise<Locator> => {
  const panel = room.page.locator(ui(UI_MARKS.panel));
  await openPane(room);
  const target = paneTab(room, id);
  await expect(target).toBeVisible();
  if ((await target.getAttribute("aria-selected")) === "true") await paneTab(room, id === PRIMING_TAB ? FALLBACK_PRIMING_TAB : PRIMING_TAB).click();
  await target.click();
  await expect(target).toHaveAttribute("aria-selected", "true");
  await expect(panel).toHaveAccessibleName(LAUNCHER_ITEMS[id].title);
  return panel;
};

export const openPanel = async (room: Room, id: PanelId): Promise<Locator> => {
  if (isWide(room)) return openInPane(room, id);
  const { page } = room;
  const panel = page.locator(ui(UI_MARKS.panel));
  await page.locator(ui(UI_MARKS.launcherHandle)).click();
  await page.locator(ui(`${UI_MARKS.launcherItemPrefix}${id}`)).click();
  await expect(panel).toHaveAccessibleName(LAUNCHER_ITEMS[id].title);
  await expect(page.locator(ui(UI_MARKS.launcherMenu)).locator('[role="menuitem"]').first()).toHaveCSS("opacity", FULLY_TRANSPARENT);
  return panel;
};

export const openSettingsTab = async (room: Room, tab: SettingsTabId): Promise<Locator> => {
  const panel = await openPanel(room, "settings");
  const button = room.page.locator(ui(`${UI_MARKS.settingsTabPrefix}${tab}`));
  await button.click();
  await expect(button).toHaveAttribute("aria-selected", "true");
  return panel;
};

export const openTodoPanel = async (room: Room): Promise<Locator> => {
  const { page } = room;
  const panel = page.locator(ui(UI_MARKS.panel));
  await page.locator(ui(UI_MARKS.todoButton)).click();
  await expect(panel).toHaveAccessibleName(LAUNCHER_ITEMS.todo.title);
  if (isWide(room)) await expect(page.locator(ui(UI_MARKS.paneToggle))).toHaveAttribute("aria-expanded", "true");
  return panel;
};

export const STACK_TOGGLE = "item-stack-toggle";

export const expandItemStack = async (room: Room): Promise<void> => {
  const toggle = room.page.locator(ui(STACK_TOGGLE));
  await expect(toggle).toBeVisible({ timeout: LINK_WAIT_MS });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
};

export const closePanel = async (room: Room): Promise<void> => {
  if (isWide(room)) {
    const toggle = room.page.locator(ui(UI_MARKS.paneToggle));
    if ((await toggle.getAttribute("aria-expanded")) === "true") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(room.page.locator(ui(UI_MARKS.panel))).toHaveCount(0);
    return;
  }
  await room.page.locator(ui(UI_MARKS.panelClose)).click();
  await expect(room.page.locator(ui(UI_MARKS.panel))).toHaveCount(0);
};
