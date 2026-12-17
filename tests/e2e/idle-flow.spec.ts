import { PRESENCE_TIMING } from "../../src/contract/types";
import { expect, test } from "./helpers/room";
import type { WindowCalls } from "./helpers/room";

const POLL_PERIODS = 3;
const VISIBILITY_WAIT_MS = PRESENCE_TIMING.pollIntervalMs * POLL_PERIODS;
const HIDDEN_AT_START: WindowCalls = { showWindow: [], hideWindow: [] };
const SHOWN_WHEN_IDLE: WindowCalls = { showWindow: [{ focus: false }], hideWindow: [] };
const HIDDEN_WHEN_ACTIVE: WindowCalls = { showWindow: [{ focus: false }], hideWindow: [null] };

test("te-idle-flow: 非表示の状態で無操作が 5 分を超えるとウィンドウが出て、操作が戻ると隠れる", async ({ launchRoom }) => {
  const { setIdleSeconds, windowCalls } = await launchRoom();
  const atStart = await windowCalls();
  expect(atStart).toEqual(HIDDEN_AT_START);

  await setIdleSeconds(PRESENCE_TIMING.idleThresholdSec);
  await expect.poll(windowCalls, { timeout: VISIBILITY_WAIT_MS }).toEqual(SHOWN_WHEN_IDLE);
  const whenIdle = await windowCalls();

  await setIdleSeconds(0);
  await expect.poll(windowCalls, { timeout: VISIBILITY_WAIT_MS }).toEqual(HIDDEN_WHEN_ACTIVE);
  const whenActive = await windowCalls();

  expect([whenIdle, whenActive]).toEqual([SHOWN_WHEN_IDLE, HIDDEN_WHEN_ACTIVE]);
});
