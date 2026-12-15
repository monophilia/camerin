import { FIXED_LINES, LAUNCHER_ITEMS, UI_MARKS } from "../../src/contract/types";
import { expect, test, ui } from "./helpers/room";

const SCHEDULE_TITLE = "歯医者の予約";
const GREETINGS: readonly string[] = [FIXED_LINES["greet-morning"].text, FIXED_LINES["greet-day"].text, FIXED_LINES["greet-night"].text];
const TAP_TEXT = FIXED_LINES["tap-1"].text;
const TAP_HEAD = TAP_TEXT.slice(0, 2);
const SPEECH_WAIT_MS = 15000;
const CLICK_ATTEMPT_MS = 1500;
const CLICK_TOTAL_MS = 30000;

test("te-manual-flow: 手動で開くと時計と挨拶が出て、ランチャーから予定を足し、キャラクターをクリックすると呼びかけのセリフが出る", async ({ launchRoom }) => {
  const { page, openManually, windowVisible, readStore, problems } = await launchRoom();
  const bubble = page.locator(ui(UI_MARKS.bubble));
  const panel = page.locator(ui(UI_MARKS.panel));

  expect(await windowVisible()).toBe(false);
  await openManually();
  await expect.poll(windowVisible).toBe(true);

  await expect(page.locator(ui(UI_MARKS.clock))).toHaveText(/^\d{2}:\d{2}$/);
  await expect(page.locator(ui(UI_MARKS.date))).toContainText(String(new Date().getFullYear()));
  await expect.poll(async () => GREETINGS.includes((await bubble.textContent()) ?? ""), { timeout: SPEECH_WAIT_MS }).toBe(true);

  await page.locator(ui(UI_MARKS.launcherHandle)).click();
  await page.locator(ui(`${UI_MARKS.launcherItemPrefix}schedule`)).click();
  await expect(panel).toHaveAccessibleName(LAUNCHER_ITEMS.schedule.title);
  await panel.locator('input[name="title"]').fill(SCHEDULE_TITLE);
  await panel.locator('button[name="add"]').click();
  await expect(panel.getByText(SCHEDULE_TITLE)).toBeVisible();
  await expect.poll(async () => (await readStore()).schedule.map((item) => item.title)).toEqual([SCHEDULE_TITLE]);
  await page.locator(ui(UI_MARKS.panelClose)).click();
  await expect(panel).toHaveCount(0);

  await expect(async () => {
    await page.locator(ui(UI_MARKS.canvas)).click();
    await expect.poll(async () => ((await bubble.textContent()) ?? "").startsWith(TAP_HEAD), { timeout: CLICK_ATTEMPT_MS }).toBe(true);
  }).toPass({ timeout: CLICK_TOTAL_MS, intervals: [250] });
  await expect(bubble).toHaveText(TAP_TEXT, { timeout: SPEECH_WAIT_MS });

  expect(problems).toEqual([]);
});
