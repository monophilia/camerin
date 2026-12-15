import { DEFAULT_MODEL, MODEL_PROBLEM_MESSAGES, STAGE_STATE, UI_MARKS, UI_MESSAGES } from "../../src/contract/types";
import type { ModelRef, StoreData } from "../../src/contract/types";
import { openPanel, showRoom } from "./helpers/flow";
import { SEED_SETTINGS, SEED_STORE, expect, prepareUserData, test, ui } from "./helpers/room";

const STAGE_WAIT_MS = 20000;
const NOTICE_WAIT_MS = 30000;

const MINI_COSTUME: ModelRef = { source: "user", id: "mini-costume" };
const MINI_COSTUME_NAME = "Mini Costume";
const BROKEN_CLIP_CYCLE: ModelRef = { source: "user", id: "broken-clip-cycle" };

const labelOf = ({ source, id }: ModelRef): string => `${source}:${id}`;

const storeSelecting = (model: ModelRef): StoreData => ({
  ...SEED_STORE,
  settings: { ...SEED_SETTINGS, display: { ...SEED_SETTINGS.display, model } },
});

test("te-model-switch: userData/models/mini-costume を組み立てて起動し、設定のパネルで Mini Costume を選ぶと、再起動せずに描いているモデルが user:mini-costume になり、保存データに残る。同じ userData で起動し直しても user:mini-costume で描く", async ({
  userDataFolder,
  launchRoom,
}) => {
  const userData = await userDataFolder();
  await prepareUserData(userData, { models: ["mini-costume"] });

  const first = await launchRoom({ userData });
  const canvas = first.page.locator(ui(UI_MARKS.canvas));
  await showRoom(first);
  await expect(canvas).toHaveAttribute(STAGE_STATE.modelAttribute, labelOf(DEFAULT_MODEL), { timeout: STAGE_WAIT_MS });

  const panel = await openPanel(first, "settings");
  await panel.locator(ui(UI_MARKS.modelSelect)).selectOption({ label: `${MINI_COSTUME_NAME}${UI_MESSAGES.modelUserSuffix}` });
  await expect(canvas).toHaveAttribute(STAGE_STATE.modelAttribute, labelOf(MINI_COSTUME), { timeout: STAGE_WAIT_MS });
  await expect(panel.locator(ui(UI_MARKS.modelStatus))).toHaveText(`${UI_MESSAGES.modelShowing}${MINI_COSTUME_NAME}`);
  await expect.poll(async () => (await first.readStore()).settings.display.model).toEqual(MINI_COSTUME);
  const switchedProblems = [...first.problems];
  await first.close();

  const second = await launchRoom({ userData });
  await expect(second.page.locator(ui(UI_MARKS.canvas))).toHaveAttribute(STAGE_STATE.modelAttribute, labelOf(MINI_COSTUME), {
    timeout: STAGE_WAIT_MS,
  });

  expect({ switchedProblems, restartedProblems: second.problems, saved: (await second.readStore()).settings.display.model }).toEqual({
    switchedProblems: [],
    restartedProblems: [],
    saved: MINI_COSTUME,
  });
});

test("te-model-fallback: 保存データが読めないモデル user:broken-clip-cycle を選んでいると、既定のモデル builtin:violet-gothic で描き、吹き出しと設定のパネルに理由を出し、保存データの選択は書き換えない", async ({
  userDataFolder,
  launchRoom,
}) => {
  const userData = await userDataFolder();
  await prepareUserData(userData, { models: ["broken-clip-cycle"], store: storeSelecting(BROKEN_CLIP_CYCLE) });

  const room = await launchRoom({ userData });
  const canvas = room.page.locator(ui(UI_MARKS.canvas));
  const bubble = room.page.locator(ui(UI_MARKS.bubble));
  await showRoom(room);
  await expect(canvas).toHaveAttribute(STAGE_STATE.modelAttribute, labelOf(DEFAULT_MODEL), { timeout: STAGE_WAIT_MS });
  await expect(bubble).toHaveText(UI_MESSAGES.modelFallback, { timeout: NOTICE_WAIT_MS });

  const panel = await openPanel(room, "settings");
  await expect(panel.locator(ui(UI_MARKS.modelStatus))).toHaveText(`${UI_MESSAGES.modelFallbackStatus}${MODEL_PROBLEM_MESSAGES["clip-chain"]}`);

  expect({ saved: (await room.readStore()).settings.display.model, problems: room.problems }).toEqual({
    saved: BROKEN_CLIP_CYCLE,
    problems: [],
  });
});
