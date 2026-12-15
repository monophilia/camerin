import { PRESENCE_TIMING } from "../../src/contract/types";
import { expect, test } from "./helpers/room";

const POLL_PERIODS = 3;
const VISIBILITY_WAIT_MS = PRESENCE_TIMING.pollIntervalMs * POLL_PERIODS;

test("te-idle-flow: 非表示の状態で無操作が 5 分を超えるとウィンドウが出て、操作が戻ると隠れる", async ({ launchRoom }) => {
  const { setIdleSeconds, windowVisible } = await launchRoom();
  const hiddenAtStart = !(await windowVisible());
  expect(hiddenAtStart).toBe(true);

  await setIdleSeconds(PRESENCE_TIMING.idleThresholdSec);
  await expect.poll(windowVisible, { timeout: VISIBILITY_WAIT_MS }).toBe(true);
  const shownWhenIdle = await windowVisible();

  await setIdleSeconds(0);
  await expect.poll(windowVisible, { timeout: VISIBILITY_WAIT_MS }).toBe(false);
  const hiddenWhenActive = !(await windowVisible());

  expect([shownWhenIdle, hiddenWhenActive]).toEqual([true, true]);
});
