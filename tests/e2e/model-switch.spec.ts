import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DEFAULT_MODEL, MODEL_CATALOG, MODEL_FILES, MODEL_PROBLEM_MESSAGES, STAGE_STATE, UI_MARKS, UI_MESSAGES } from "../../src/contract/types";
import type { ModelRef, StoreData } from "../../src/contract/types";
import { openSettingsTab, showRoom } from "./helpers/flow";
import { countMagenta, jpegOf } from "./helpers/pixels";
import { SEED_SETTINGS, SEED_STORE, expect, prepareUserData, test, ui } from "./helpers/room";
import { solidPng } from "./helpers/solid-png";

const STAGE_WAIT_MS = 20000;
const NOTICE_WAIT_MS = 30000;
const RELOAD_WAIT_MS = 20000;

const FIRST_BACKGROUND = { width: 320, height: 180 } as const;
const NEXT_BACKGROUND = { width: 160, height: 90 } as const;
const NEXT_FACE = { width: 64, height: 80 } as const;
const MAGENTA = [255, 0, 255, 255] as const;
const FACE_IMAGE = "face_base.png";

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

  const panel = await openSettingsTab(first, "display");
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

test("te-model-reload: 設定のパネルの再読込を押すと、userData/models/mini-costume の room_bg.jpg と parts/face_base.png を差し替えた後の新しい画像（寸法も違う）で、部屋の背景とキャラクターを描き直す", async ({
  userDataFolder,
  launchRoom,
}) => {
  const userData = await userDataFolder();
  await prepareUserData(userData, { models: ["mini-costume"], store: storeSelecting(MINI_COSTUME) });
  const room = await launchRoom({ userData });
  const { page } = room;
  const canvas = page.locator(ui(UI_MARKS.canvas));
  const background = page.locator(ui(UI_MARKS.roomBackground));
  await showRoom(room);
  await expect(canvas).toHaveAttribute(STAGE_STATE.modelAttribute, labelOf(MINI_COSTUME), { timeout: STAGE_WAIT_MS });

  const panel = await openSettingsTab(room, "display");
  const reloadButton = panel.locator(ui(UI_MARKS.modelReload));
  const modelDir = join(userData, MODEL_CATALOG.userDir, MINI_COSTUME.id);
  const reload = async (): Promise<void> => {
    await reloadButton.click();
    await expect(reloadButton).toBeEnabled({ timeout: RELOAD_WAIT_MS });
  };
  const backgroundWidth = (): Promise<number> => background.evaluate((element) => (element instanceof HTMLImageElement ? element.naturalWidth : -1));

  await writeFile(join(modelDir, MODEL_FILES.background), await jpegOf(page, FIRST_BACKGROUND.width, FIRST_BACKGROUND.height));
  await reload();
  await expect.poll(backgroundWidth, { timeout: RELOAD_WAIT_MS }).toBe(FIRST_BACKGROUND.width);

  await writeFile(join(modelDir, MODEL_FILES.background), await jpegOf(page, NEXT_BACKGROUND.width, NEXT_BACKGROUND.height));
  await writeFile(join(modelDir, MODEL_FILES.partsDir, FACE_IMAGE), solidPng(NEXT_FACE.width, NEXT_FACE.height, MAGENTA));
  await reload();
  await expect.poll(backgroundWidth, { timeout: RELOAD_WAIT_MS }).toBe(NEXT_BACKGROUND.width);
  await expect.poll(() => countMagenta(canvas), { timeout: RELOAD_WAIT_MS }).toBeGreaterThan(0);
  expect(room.problems).toEqual([]);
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

  const panel = await openSettingsTab(room, "display");
  await expect(panel.locator(ui(UI_MARKS.modelStatus))).toHaveText(`${UI_MESSAGES.modelFallbackStatus}${MODEL_PROBLEM_MESSAGES["clip-chain"]}`);

  expect({ saved: (await room.readStore()).settings.display.model, problems: room.problems }).toEqual({
    saved: BROKEN_CLIP_CYCLE,
    problems: [],
  });
});
