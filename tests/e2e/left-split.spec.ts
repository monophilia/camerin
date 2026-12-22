import { readdir, stat } from "node:fs/promises";
import { basename } from "node:path";
import type { Page } from "@playwright/test";
import { FIXED_LINES, HUD_LAYOUT, PANE_STATE, UI_MARKS, UI_MESSAGES } from "../../src/contract/types";
import type { PanelId } from "../../src/contract/types";
import { STACK_TOGGLE, expandItemStack, openPane, openPanel, showRoom, waitForLink } from "./helpers/flow";
import { EPSILON_PX, lineCountOf, overlapsAmong, overlapsWith, rectOf, settled } from "./helpers/layout-probe";
import type { Named, Rect } from "./helpers/layout-probe";
import { LEFT_SPLIT_SHOT_WIDTHS_PX, MIN_SPEECH_LINES, captureLayouts, shotDirectory, shotNames, speakOverOpenLine, speechOf } from "./helpers/layout-shots";
import type { Speech } from "./helpers/layout-shots";
import { SEED_SETTINGS, expect, test, ui } from "./helpers/room";
import { SPLIT_OVERFLOW_SPEECH, SPLIT_STORE } from "./helpers/split-fixture";
import { headBoxAt } from "./helpers/stage-geometry";

type Size = { readonly width: number; readonly height: number };

const GEOMETRY_SIZES: readonly Size[] = [
  { width: 768, height: 800 },
  { width: 900, height: 800 },
  { width: 1100, height: 800 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1728, height: 900 },
];
const DEFAULT_SIZE: Size = { width: 1280, height: 800 };
const NARROW_SIZE: Size = { width: 600, height: 800 };
const CARDS = ".stack-card";
const CLOCK_PILL = ".clock-pill";
const FLOW_TIMEOUT_MS = 300000;
const SHOTS_TIMEOUT_MS = 1800000;
const POSITION_TOLERANCE_PX = 1;

const QUESTION_STORE = { ...SPLIT_STORE, settings: { ...SEED_SETTINGS, mcp: { enabled: true } } };

type Parts = {
  readonly pane: Rect | null;
  readonly toggle: Rect | null;
  readonly stage: Rect | null;
  readonly pill: Rect | null;
  readonly todo: Rect | null;
  readonly voice: Rect | null;
  readonly weather: Rect | null;
  readonly bubble: Rect | null;
  readonly stack: Rect | null;
};

const partsOf = async (page: Page): Promise<Parts> => ({
  pane: await rectOf(page, ui(UI_MARKS.workspacePane)),
  toggle: await rectOf(page, ui(UI_MARKS.paneToggle)),
  stage: await rectOf(page, ui(UI_MARKS.canvas)),
  pill: await rectOf(page, CLOCK_PILL),
  todo: await rectOf(page, ui(UI_MARKS.todoButton)),
  voice: await rectOf(page, ui(UI_MARKS.voiceToggle)),
  weather: await rectOf(page, ui(UI_MARKS.weatherWidget)),
  bubble: await rectOf(page, ui(UI_MARKS.bubble)),
  stack: await rectOf(page, ui("item-stack")),
});

const topBarParts = (parts: Parts): readonly Named[] => [
  ["時刻のピル", parts.pill],
  ["Todo のボタン", parts.todo],
  ["読み上げのボタン", parts.voice],
  ["天気", parts.weather],
];

const stageParts = (parts: Parts): readonly Named[] => [...topBarParts(parts), ["吹き出し", parts.bubble], ["item スタック", parts.stack]];

const headBoxOf = (stage: Rect): { readonly top: number; readonly bottom: number } => headBoxAt({ width: stage.width, height: stage.height });

const insideStage = (where: string, stage: Rect, parts: readonly Named[]): readonly string[] =>
  parts.flatMap(([name, rect]) =>
    rect === null
      ? [`${where}: ${name} が無い`]
      : rect.left < stage.left - EPSILON_PX || rect.right > stage.right + EPSILON_PX || rect.top < -EPSILON_PX || rect.bottom > stage.bottom + EPSILON_PX
        ? [`${where}: ${name} がステージ（${stage.left}〜${stage.right}）の外へ出る（${rect.left}〜${rect.right}、上 ${rect.top}、下 ${rect.bottom}）`]
        : [],
  );

const topBarBottomOf = (parts: Parts): number => Math.max(...topBarParts(parts).map(([, rect]) => rect?.bottom ?? 0));

const stackBelowHead = (where: string, stage: Rect, stack: Rect | null): readonly string[] => {
  const head = headBoxOf(stage);
  return stack !== null && stack.top < head.bottom ? [`${where}: item スタックの上端 ${stack.top} が頭の箱の下端 ${head.bottom} より上`] : [];
};

const geometryViolations = async (page: Page, where: string, size: Size, parts: Parts, expanded: boolean): Promise<readonly string[]> => {
  const { pane, toggle, stage } = parts;
  if (pane === null || toggle === null || stage === null) return [`${where}: ペイン・畳むボタン・ステージのどれかが無い`];
  const state = expanded ? `${where} スタックを開いた時` : where;
  const head = headBoxOf(stage);
  const aside: readonly Named[] = [
    ["ペイン", pane],
    ["畳むボタン", toggle],
  ];
  const handleShown = await page.locator(ui(UI_MARKS.launcherHandle)).isVisible();
  const paneShown = await page.locator(ui(UI_MARKS.workspacePane)).isVisible();
  const lines = await lineCountOf(page, ui(UI_MARKS.bubble));
  return [
    ...(paneShown ? [] : [`${state}: ペインが見えない`]),
    ...(pane.right > size.width / 2 + EPSILON_PX ? [`${state}: ペインの右端 ${pane.right} が幅の半分を超える`] : []),
    ...(Math.abs(stage.left - size.width / 2) > POSITION_TOLERANCE_PX ? [`${state}: room-canvas の左端 ${stage.left} が幅の半分でない`] : []),
    ...(Math.abs(stage.right - size.width) > POSITION_TOLERANCE_PX ? [`${state}: room-canvas の右端 ${stage.right} が画面の右端でない`] : []),
    ...(handleShown ? [`${state}: 右下のメニューボタンが見える`] : []),
    ...(lines >= MIN_SPEECH_LINES ? [] : [`${state}: 吹き出しが ${lines} 行（${MIN_SPEECH_LINES} 行以上を期待）`]),
    ...insideStage(state, stage, stageParts(parts)),
    ...stageParts(parts).flatMap((part) => overlapsWith(state, part, aside)),
    ...overlapsAmong(state, stageParts(parts)),
    ...(parts.bubble !== null && parts.bubble.bottom >= head.top ? [`${state}: 吹き出しの下端 ${parts.bubble.bottom} が頭の上端 ${head.top} に届く`] : []),
    ...(topBarBottomOf(parts) >= head.top ? [`${state}: 最上部の行の下端 ${topBarBottomOf(parts)} が頭の上端 ${head.top} に届く`] : []),
    ...stackBelowHead(state, stage, parts.stack),
  ];
};

test("te-left-split-geometry: 接続中で質問カード 2 枚の item スタックが出ている時、幅 768・900・1100・1280・1440・1728 で、ペインが見えて右端が幅の半分以下、room-canvas が右半分、右下のメニューボタンが無く、最上部の行・吹き出し・スタックがステージの中でペイン・畳むボタン・互いに重ならず、頭の上端より上に在り、スタックは畳んだ時も開いた時も頭の箱の下端より下に在る", async ({
  launchRoom,
  connectBot,
}) => {
  test.setTimeout(FLOW_TIMEOUT_MS);
  const room = await launchRoom({ orca: { question: true }, store: QUESTION_STORE });
  const { page, problems } = room;
  await showRoom(room);
  await waitForLink(room);
  await expect(page.locator(CARDS)).toHaveCount(2);
  await expect(page.locator(ui(UI_MARKS.bubble))).toHaveText(FIXED_LINES["question-asked"].text);
  const speech = speechOf(await connectBot(room.relayPort, await room.readToken()), SPLIT_OVERFLOW_SPEECH);
  await room.resize(DEFAULT_SIZE.width, DEFAULT_SIZE.height);
  await openPanel(room, "news");
  await speakOverOpenLine(page, FIXED_LINES["open-news"].text, speech);

  const violations: string[] = [];
  for (const size of GEOMETRY_SIZES) {
    const where = `幅 ${size.width}`;
    await room.resize(size.width, size.height);
    await openPane(room);
    await expect(page.locator(ui(UI_MARKS.bubble))).toHaveText(speech.text);
    violations.push(...(await geometryViolations(page, where, size, await settled(page, () => partsOf(page)), false)));
    await expandItemStack(room);
    violations.push(...(await geometryViolations(page, where, size, await settled(page, () => partsOf(page)), true)));
    await page.locator(ui(STACK_TOGGLE)).click();
    await expect(page.locator(ui(STACK_TOGGLE))).toHaveAttribute("aria-expanded", "false");
  }

  expect({ violations, problems }).toEqual({ violations: [], problems: [] });
});

const selectedTab = (page: Page): Promise<string | null> =>
  page.locator(`${ui(UI_MARKS.paneTabs)} [role="tab"][aria-selected="true"]`).first().getAttribute("data-ui");

test("te-left-split-collapse: 幅 1280 で畳むボタンを押すと、ペインが見えず、room-canvas が左端 0・全幅になり、畳むボタンが左上で最上部の行の 4 つの部品と重ならない。もう一度押すと同じタブで戻る。畳んだ全幅で質問カード 2 枚のスタックを開くと、上端が頭の箱の下端より下", async ({
  launchRoom,
}) => {
  test.setTimeout(FLOW_TIMEOUT_MS);
  const room = await launchRoom({ orca: { question: true } });
  const { page, problems } = room;
  const toggle = page.locator(ui(UI_MARKS.paneToggle));
  const pane = page.locator(ui(UI_MARKS.workspacePane));
  await showRoom(room);
  await waitForLink(room);
  await room.resize(DEFAULT_SIZE.width, DEFAULT_SIZE.height);
  await expect(page.locator(CARDS)).toHaveCount(2);
  await openPanel(room, "chat");
  const tabBefore = await selectedTab(page);
  const labelOpen = await toggle.getAttribute("aria-label");

  await toggle.click();
  await expect(pane).toBeHidden();
  await expect(page.locator("html")).toHaveAttribute(PANE_STATE.attribute, PANE_STATE.closed);
  const collapsed = await settled(page, () => partsOf(page));
  const labelClosed = await toggle.getAttribute("aria-label");
  const edge = HUD_LAYOUT.topBar.edgePx;

  const collapsedViolations = [
    ...(collapsed.stage !== null && Math.abs(collapsed.stage.left) <= EPSILON_PX && Math.abs(collapsed.stage.width - DEFAULT_SIZE.width) <= POSITION_TOLERANCE_PX
      ? []
      : [`room-canvas が全幅でない（left ${collapsed.stage?.left}、width ${collapsed.stage?.width}）`]),
    ...(collapsed.toggle !== null && collapsed.toggle.left <= edge + EPSILON_PX && collapsed.toggle.top <= edge + EPSILON_PX ? [] : ["畳むボタンが左上に無い"]),
    ...overlapsWith("畳んだ時", ["畳むボタン", collapsed.toggle], topBarParts(collapsed)),
  ];

  await toggle.click();
  await expect(pane).toBeVisible();
  const tabAfter = await selectedTab(page);
  const panelAfter = await page.locator(ui(UI_MARKS.panel)).count();

  await toggle.click();
  await expect(pane).toBeHidden();
  await expandItemStack(room);
  const opened = await settled(page, () => partsOf(page));
  const stackViolations = opened.stage === null ? ["room-canvas が無い"] : stackBelowHead("畳んだ全幅", opened.stage, opened.stack);

  expect({ collapsedViolations, stackViolations, tab: [tabBefore, tabAfter], labels: [labelOpen, labelClosed], panelAfter, problems }).toEqual({
    collapsedViolations: [],
    stackViolations: [],
    tab: [`${UI_MARKS.paneTabPrefix}chat`, `${UI_MARKS.paneTabPrefix}chat`],
    labels: [UI_MESSAGES.paneCollapse, UI_MESSAGES.paneExpand],
    panelAfter: 1,
    problems: [],
  });
});

const PANEL_TABS: readonly (readonly [PanelId, string])[] = [
  ["schedule", "予定"],
  ["todo", "Todo"],
  ["tasks", "タスク"],
  ["settings", "設定"],
  ["chat", "チャット"],
  ["news", "ニュース"],
  ["notices", "通知"],
];

test("te-left-split-panels: 幅 1280 の接続中に、予定・Todo・タスク・設定・チャット・ニュース・通知のタブで、パネルの矩形がペインの矩形の中に在る", async ({ launchRoom }) => {
  test.setTimeout(FLOW_TIMEOUT_MS);
  const room = await launchRoom({ orca: { question: false }, store: SPLIT_STORE });
  const { page, problems } = room;
  await showRoom(room);
  await waitForLink(room);
  await room.resize(DEFAULT_SIZE.width, DEFAULT_SIZE.height);

  const outside: string[] = [];
  for (const [id, label] of PANEL_TABS) {
    await openPanel(room, id);
    const { panel, pane } = await settled(page, async () => ({
      panel: await rectOf(page, ui(UI_MARKS.panel)),
      pane: await rectOf(page, ui(UI_MARKS.workspacePane)),
    }));
    const inside =
      panel !== null &&
      pane !== null &&
      panel.left >= pane.left - EPSILON_PX &&
      panel.right <= pane.right + EPSILON_PX &&
      panel.top >= pane.top - EPSILON_PX &&
      panel.bottom <= pane.bottom + EPSILON_PX;
    if (!inside) outside.push(`${label}のパネルがペインの外へ出る`);
  }

  expect(outside).toEqual([]);
  expect(problems).toEqual([]);
});

test("te-left-split-offline: Orca の CLI が無い幅 1280 で、チャットのタブが見え、押すと案内と 2 つのボタンが出る。Orca の設定を開くボタンでペインに設定の orca のタブが入る", async ({
  launchRoom,
}) => {
  const room = await launchRoom();
  const { page, problems } = room;
  await showRoom(room);
  await room.resize(DEFAULT_SIZE.width, DEFAULT_SIZE.height);
  const chatTab = page.locator(ui(`${UI_MARKS.paneTabPrefix}chat`));
  await expect(chatTab).toBeVisible();
  await chatTab.click();

  const offline = page.locator(ui(UI_MARKS.chatOffline));
  await expect(offline).toBeVisible();
  await expect(page.locator(ui(UI_MARKS.chatOfflineOrca))).toBeVisible();
  await expect(page.locator(ui(UI_MARKS.chatOfflineConnection))).toBeVisible();
  await page.locator(ui(UI_MARKS.chatOfflineOrca)).click();

  await expect(page.locator(ui(`${UI_MARKS.paneTabPrefix}settings`))).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(ui(`${UI_MARKS.settingsTabPrefix}orca`))).toHaveAttribute("aria-selected", "true");
  await expect(offline).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("te-narrow-unchanged: 幅 600 では workspace-pane と pane-toggle が見えず、右下のメニューボタンが見え、接続中はチャット欄が在り、room-canvas が画面全体", async ({
  launchRoom,
}) => {
  const room = await launchRoom({ orca: { question: false } });
  const { page, problems } = room;
  await showRoom(room);
  await waitForLink(room);
  await room.resize(NARROW_SIZE.width, NARROW_SIZE.height);

  await expect(page.locator(ui(UI_MARKS.workspacePane))).toBeHidden();
  await expect(page.locator(ui(UI_MARKS.paneToggle))).toBeHidden();
  await expect(page.locator(ui(UI_MARKS.launcherHandle))).toBeVisible();
  await expect(page.locator(ui(UI_MARKS.chatBar))).toBeVisible();
  const stage = await settled(page, () => rectOf(page, ui(UI_MARKS.canvas)));

  expect({ left: stage?.left, top: stage?.top, width: stage?.width, height: stage?.height, problems }).toEqual({
    left: 0,
    top: 0,
    width: NARROW_SIZE.width,
    height: NARROW_SIZE.height,
    problems: [],
  });
});

test("te-left-split-shots: CHARACTER_ROOM_E2E_SHOTS が在る時、幅 1728・1440・1280・1100・900・768 でニュース・チャット・通知・設定・畳んだ画面・5 行以上のセリフの画面・開いた要確認のスタックの画面を、幅 600 で基本・メニュー・ニュースの詳細・チャット欄の画面を、そのフォルダへ撮る（無い時は撮らない）", async ({
  launchRoom,
  connectBot,
}) => {
  test.setTimeout(SHOTS_TIMEOUT_MS);
  const directory = shotDirectory();
  if (directory === null) return;
  const room = await launchRoom({ orca: { question: true, longHistory: true }, store: QUESTION_STORE });
  await showRoom(room);
  await waitForLink(room);
  const bot = await connectBot(room.relayPort, await room.readToken());
  const speech = speechOf(bot, SPLIT_OVERFLOW_SPEECH);
  const namesOnlySpeech: Speech = { text: SPLIT_OVERFLOW_SPEECH, say: async () => undefined };
  const options = { connected: true, split: true, stack: true, widths: LEFT_SPLIT_SHOT_WIDTHS_PX };
  const expectedShots = shotNames("left-split", { ...options, speech: namesOnlySpeech });

  const written = await captureLayouts(room, "left-split", { ...options, speech });

  expect(written.map((path) => basename(path))).toEqual(expectedShots);
  expect(written.length > 0).toBe(true);
  const sizes = await Promise.all(written.map(async (path) => (await stat(path)).size));
  expect(sizes.every((size) => size > 0)).toBe(true);
  expect((await readdir(directory)).filter((name) => expectedShots.includes(name)).toSorted()).toEqual(expectedShots.toSorted());
});
