import { FIXED_LINES, LAUNCHER_ITEMS, STAGE_STATE, UI_MARKS, WEATHER } from "../../src/contract/types";
import { captureLayouts } from "./helpers/layout-shots";
import { STUB_FORECAST, expect, test, ui } from "./helpers/room";

const SCHEDULE_TITLE = "歯医者の予約";
const DRAFT_TITLE = "追加の予定";
const DRAFT_TIME = "10:30";
const GREETINGS: readonly string[] = [FIXED_LINES["greet-morning"].text, FIXED_LINES["greet-day"].text, FIXED_LINES["greet-night"].text];
const TAP_TEXT = FIXED_LINES["tap-1"].text;
const SPEECH_WAIT_MS = 15000;
const STAGE_WAIT_MS = 20000;
const CHARACTER_BODY_Y_RATIO = 0.6;
const CHARACTER_BODY_X_RATIO = 0.5;
const TEMPERATURE_TEXT = `${STUB_FORECAST.tempC}°C`;

const pad2 = (value: number): string => String(value).padStart(2, "0");

const localToday = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
};

test("te-manual-flow: 手動で開くと描画先が ready になり、時計と挨拶と天気ウィジェットが出る。右下のボタンから予定を追加でき、天気の詳細を開け、キャラクターを押すとタップのセリフが出る", async ({
  launchRoom,
}) => {
  const room = await launchRoom();
  const { page, openManually, windowCalls, readStore, problems } = room;
  const bubble = page.locator(ui(UI_MARKS.bubble));
  const panel = page.locator(ui(UI_MARKS.panel));
  const canvas = page.locator(ui(UI_MARKS.canvas));
  const widget = page.locator(ui(UI_MARKS.weatherWidget));
  const popover = page.locator(ui(UI_MARKS.weatherPopover));

  expect(await windowCalls()).toEqual({ showWindow: [], hideWindow: [] });
  await openManually();
  await expect.poll(windowCalls).toEqual({ showWindow: [{ focus: true }], hideWindow: [] });

  await expect(canvas).toHaveAttribute(STAGE_STATE.attribute, STAGE_STATE.ready, { timeout: STAGE_WAIT_MS });
  const stage = await canvas.getAttribute(STAGE_STATE.attribute);

  await expect(page.locator(ui(UI_MARKS.clock))).toHaveText(/^\d{2}:\d{2}$/);
  await expect(page.locator(ui(UI_MARKS.date))).toContainText(String(new Date().getFullYear()));
  await expect.poll(async () => GREETINGS.includes((await bubble.textContent()) ?? ""), { timeout: SPEECH_WAIT_MS }).toBe(true);
  await expect(widget).toContainText(TEMPERATURE_TEXT);
  const widgetShown = await widget.isVisible();

  await page.locator(ui(UI_MARKS.launcherHandle)).click();
  await page.locator(ui(`${UI_MARKS.launcherItemPrefix}schedule`)).click();
  await expect(panel).toHaveAccessibleName(LAUNCHER_ITEMS.schedule.title);
  await panel.locator('input[name="title"]').fill(SCHEDULE_TITLE);
  await panel.locator('button[name="add"]').click();
  await expect(panel.getByText(SCHEDULE_TITLE)).toBeVisible();
  await expect.poll(async () => (await readStore()).schedule.map((item) => item.title)).toEqual([SCHEDULE_TITLE]);
  const scheduleAdded = (await readStore()).schedule.some((item) => item.title === SCHEDULE_TITLE);

  const titleInput = panel.locator('input[name="title"]');
  const timeInput = panel.locator('input[name="time"]');
  const dateInput = panel.locator('input[name="date"]');
  await timeInput.fill(DRAFT_TIME);
  await titleInput.fill(DRAFT_TITLE);
  await panel.locator('input[name="done"]').first().check();
  await expect.poll(async () => (await readStore()).schedule.map((item) => item.done)).toEqual([true]);
  await expect(timeInput).toHaveValue(DRAFT_TIME);
  await expect(titleInput).toHaveValue(DRAFT_TITLE);
  const draftKept = { title: await titleInput.inputValue(), time: await timeInput.inputValue() };
  await panel.locator('button[name="add"]').click();
  await expect.poll(async () => (await readStore()).schedule.length).toBe(2);
  const formAfterAdd = { title: await titleInput.inputValue(), time: await timeInput.inputValue(), date: await dateInput.inputValue() };
  await page.locator(ui(UI_MARKS.panelClose)).click();
  await expect(panel).toHaveCount(0);

  await widget.click();
  await expect(popover).toBeVisible();
  await expect(popover).toContainText(TEMPERATURE_TEXT);
  await expect(popover.locator("li")).toHaveCount(WEATHER.hourlyHours.length);
  await expect(popover.locator(ui(UI_MARKS.weatherRefresh))).toBeEnabled();
  const popoverShown = await popover.isVisible();
  await page.keyboard.press("Escape");
  await expect(popover).toBeHidden();

  const bounds = await canvas.boundingBox();
  const position = { x: (bounds?.width ?? 0) * CHARACTER_BODY_X_RATIO, y: (bounds?.height ?? 0) * CHARACTER_BODY_Y_RATIO };
  await canvas.click({ position });
  await expect(bubble).toHaveText(TAP_TEXT, { timeout: SPEECH_WAIT_MS });
  const tapLine = (await bubble.textContent()) === TAP_TEXT;

  expect({ stage, widget: widgetShown, scheduleAdded, draftKept, formAfterAdd, popover: popoverShown, tapLine, problems }).toEqual({
    stage: STAGE_STATE.ready,
    widget: true,
    scheduleAdded: true,
    draftKept: { title: DRAFT_TITLE, time: DRAFT_TIME },
    formAfterAdd: { title: "", time: "", date: localToday() },
    popover: true,
    tapLine: true,
    problems: [],
  });

  await captureLayouts(room, "local");
});
