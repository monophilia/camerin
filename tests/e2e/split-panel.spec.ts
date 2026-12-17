import type { Locator, Page } from "@playwright/test";
import { FIXED_LINES, HUD_LAYOUT, LAUNCHER_ITEMS, UI_MARKS } from "../../src/contract/types";
import type { PanelId } from "../../src/contract/types";
import { LONG_HISTORY_COUNT, ORCA_FIXTURE } from "./helpers/fake-orca";
import { LINK_WAIT_MS, closePanel, openPanel, showRoom, waitForLink } from "./helpers/flow";
import { EPSILON_PX, overlaps, overlapsWith, rectOf, settled } from "./helpers/layout-probe";
import type { Rect } from "./helpers/layout-probe";
import { MIN_SPEECH_LINES, speakOverOpenLine, speechOf } from "./helpers/layout-shots";
import { SEED_SETTINGS, expect, test, ui } from "./helpers/room";
import type { Room } from "./helpers/room";
import { SPLIT_NEWS, SPLIT_NOTICES, SPLIT_OVERFLOW_SPEECH, SPLIT_STORE } from "./helpers/split-fixture";
import { headBoxAt } from "./helpers/stage-geometry";

type Size = { readonly width: number; readonly height: number };

const WIDE: Size = { width: 1280, height: 800 };
const MIDDLE: Size = { width: 900, height: 800 };
const NARROW: Size = { width: 600, height: 800 };
const SPEECH_SIZES: readonly Size[] = [WIDE, { width: 1440, height: 800 }, { width: 1728, height: 800 }, MIDDLE];
const SPLIT_IDS: readonly PanelId[] = ["chat", "news", "notices"];
const CHAT_TEXT = "こんにちは";
const FLOW_TIMEOUT_MS = 180000;
const WHEEL_DELTA_PX = 120;
const WHEEL_WAIT_MS = 2000;
const WHEEL_POLL_MS = 50;

const [OLDER_NEWS, NEWER_NEWS] = SPLIT_NEWS;
const [OLDER_NOTICE, NEWER_NOTICE] = SPLIT_NOTICES;

const fabBehindSheet = (page: Page): Promise<boolean> =>
  page.evaluate(
    ({ fabSelector, panelSelector }) => {
      const fab = document.querySelector(fabSelector)?.getBoundingClientRect();
      if (fab === undefined) return false;
      const front = document.elementFromPoint(fab.left + fab.width / 2, fab.top + fab.height / 2);
      return front !== null && front.closest(panelSelector) !== null;
    },
    { fabSelector: ui(UI_MARKS.launcherHandle), panelSelector: ui(UI_MARKS.panel) },
  );

const placementViolations = async (room: Room, size: Size, id: PanelId): Promise<readonly string[]> => {
  const { page } = room;
  const where = `幅 ${size.width} ${LAUNCHER_ITEMS[id].title}のパネル`;
  const wide = size.width >= HUD_LAYOUT.narrowBelowPx;
  const { panel, fab, bar, pane } = await settled(page, async () => ({
    panel: await rectOf(page, ui(UI_MARKS.panel)),
    fab: await rectOf(page, ui(UI_MARKS.launcherHandle)),
    bar: await rectOf(page, ui(UI_MARKS.chatBar)),
    pane: wide ? await rectOf(page, ui(UI_MARKS.workspacePane)) : null,
  }));
  const behind = wide ? true : await fabBehindSheet(page);
  const sheet = [
    ...(bar === null ? [`${where}: チャット欄が無い`] : []),
    ...overlapsWith(where, ["パネル", panel], [["チャット欄", bar]]),
    ...(behind ? [] : [`${where}: 右下のボタンがシートの後ろに無い`]),
  ];
  const insidePane =
    panel !== null && pane !== null && (panel.left < pane.left - EPSILON_PX || panel.right > pane.right + EPSILON_PX || panel.top < pane.top - EPSILON_PX || panel.bottom > pane.bottom + EPSILON_PX)
      ? [`${where}: パネルがペインの外へ出る`]
      : [];
  return [
    ...(panel === null ? [`${where}: パネルが無い`] : []),
    ...(wide ? (pane === null ? [`${where}: ペインが無い`] : insidePane) : [...(fab === null ? [`${where}: 右下のボタンが無い`] : []), ...sheet]),
  ];
};

const placementViolationsAt = async (room: Room, size: Size): Promise<readonly string[]> => {
  await room.resize(size.width, size.height);
  const found: string[] = [];
  for (const id of SPLIT_IDS) {
    await openPanel(room, id);
    found.push(...(await placementViolations(room, size, id)));
    await closePanel(room);
  }
  return found;
};

type Front = "bubble" | "panel" | "backdrop" | "other";

type SheetFront = {
  readonly overlapsPanel: boolean;
  readonly front: Front;
  readonly closeReceives: boolean;
};

const sheetFront = (page: Page): Promise<SheetFront | null> =>
  page.evaluate(
    ({ bubbleSelector, panelSelector, closeSelector, backdropSelector }) => {
      const bubble = document.querySelector(bubbleSelector);
      const panel = document.querySelector(panelSelector);
      const close = document.querySelector(closeSelector);
      if (bubble === null || panel === null || close === null) return null;
      const b = bubble.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      const c = close.getBoundingClientRect();
      const overlapsPanel = Math.min(b.right, p.right) > Math.max(b.left, p.left) && Math.min(b.bottom, p.bottom) > Math.max(b.top, p.top);
      const isIn = (element: Element | null, selector: string): boolean => (element?.closest(selector) ?? null) !== null;
      const painted = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      const front: Front = isIn(painted, bubbleSelector) ? "bubble" : isIn(painted, panelSelector) ? "panel" : isIn(painted, backdropSelector) ? "backdrop" : "other";
      return {
        overlapsPanel,
        front,
        closeReceives: isIn(document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2), closeSelector),
      };
    },
    {
      bubbleSelector: ui(UI_MARKS.bubble),
      panelSelector: ui(UI_MARKS.panel),
      closeSelector: ui(UI_MARKS.panelClose),
      backdropSelector: ui(UI_MARKS.panelBackdrop),
    },
  );

const sheetFrontOn = async (room: Room, id: PanelId): Promise<SheetFront | null> => {
  const { page } = room;
  await openPanel(room, id);
  await expect(page.locator(ui(UI_MARKS.bubble))).toBeVisible();
  const front = await settled(page, () => sheetFront(page));
  await closePanel(room);
  return front;
};

type SpeechTarget = { readonly id: PanelId; readonly row: string; readonly title: string; readonly openLine: string };

const SPEECH_TARGETS: readonly SpeechTarget[] = [
  { id: "news", row: ".news-item", title: ".news-detail-title", openLine: FIXED_LINES["open-news"].text },
  { id: "notices", row: ui(UI_MARKS.noticeSelect), title: ".notice-detail-title", openLine: FIXED_LINES["open-notices"].text },
];

type ClearanceProbe = {
  readonly bubble: Rect;
  readonly pane: Rect;
  readonly stage: Rect;
  readonly rowHit: boolean;
  readonly titleHit: boolean | null;
  readonly overflowing: boolean;
};

type Clearance = {
  readonly bubbleAboveHead: boolean;
  readonly bubbleClearOfPane: boolean;
  readonly rowHit: boolean;
  readonly titleHit: boolean | null;
  readonly overflowing: boolean;
  readonly wheel: { readonly before: number; readonly scrolled: boolean };
};

const expectedClearance = ({ width }: Size): Clearance => ({
  bubbleAboveHead: true,
  bubbleClearOfPane: true,
  rowHit: true,
  titleHit: width >= HUD_LAYOUT.workspacePane.splitMinPx ? true : null,
  overflowing: true,
  wheel: { before: 0, scrolled: true },
});

const clearanceProbe = (page: Page, target: SpeechTarget): Promise<ClearanceProbe | null> =>
  page.evaluate(
    ({ bubbleSelector, panelSelector, paneSelector, stageSelector, row, title }) => {
      const bubble = document.querySelector(bubbleSelector);
      const panel = document.querySelector(panelSelector);
      const pane = document.querySelector(paneSelector);
      const stage = document.querySelector(stageSelector);
      const firstRow = panel?.querySelector(row) ?? null;
      const heading = panel?.querySelector(title) ?? null;
      if (bubble === null || panel === null || pane === null || stage === null || firstRow === null) return null;
      const rectOfElement = (element: Element): Rect => {
        const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
        return { left, right, top, bottom, width, height };
      };
      const receives = (element: Element, selector: string): boolean => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return document.elementFromPoint(left + width / 2, top + height / 2)?.closest(selector) === element;
      };
      return {
        bubble: rectOfElement(bubble),
        pane: rectOfElement(pane),
        stage: rectOfElement(stage),
        rowHit: receives(firstRow, row),
        titleHit: heading === null ? null : receives(heading, title),
        overflowing: bubble.scrollHeight > bubble.clientHeight,
      };
    },
    {
      bubbleSelector: ui(UI_MARKS.bubble),
      panelSelector: ui(UI_MARKS.panel),
      paneSelector: ui(UI_MARKS.workspacePane),
      stageSelector: ui(UI_MARKS.canvas),
      row: target.row,
      title: target.title,
    },
  );

const bubbleScrollTop = (page: Page): Promise<number> =>
  page.evaluate((selector) => document.querySelector(selector)?.scrollTop ?? -1, ui(UI_MARKS.bubble));

const waitForScrollStart = async (page: Page, before: number, deadline = Date.now() + WHEEL_WAIT_MS): Promise<boolean> => {
  if ((await bubbleScrollTop(page)) > before) return true;
  if (Date.now() >= deadline) return false;
  await page.waitForTimeout(WHEEL_POLL_MS);
  return waitForScrollStart(page, before, deadline);
};

const wheelOverBubble = async (page: Page, bubble: Rect): Promise<Clearance["wheel"]> => {
  await page.evaluate((selector) => document.querySelector(selector)?.scrollTo({ top: 0 }), ui(UI_MARKS.bubble));
  const before = await settled(page, () => bubbleScrollTop(page));
  await page.mouse.move(bubble.left + bubble.width / 2, bubble.top + bubble.height / 2);
  await page.mouse.wheel(0, WHEEL_DELTA_PX);
  const moved = await waitForScrollStart(page, before);
  const after = moved ? await settled(page, () => bubbleScrollTop(page)) : await bubbleScrollTop(page);
  return { before, scrolled: after > before };
};

const clearanceAt = async (page: Page, size: Size, target: SpeechTarget): Promise<readonly [string, Clearance | null]> => {
  await expect(page.locator(ui(UI_MARKS.bubble))).toHaveText(SPLIT_OVERFLOW_SPEECH);
  const expectedLayout = size.width >= HUD_LAYOUT.workspacePane.splitMinPx ? "split" : "stacked";
  await expect(page.locator(`${ui(UI_MARKS.panel)} .split`)).toHaveAttribute("data-layout", expectedLayout);
  const probe = await settled(page, () => clearanceProbe(page, target));
  const where = `幅 ${size.width} ${LAUNCHER_ITEMS[target.id].title}`;
  if (probe === null) return [where, null];
  return [
    where,
    {
      bubbleAboveHead: probe.bubble.bottom < headBoxAt({ width: probe.stage.width, height: probe.stage.height }).top,
      bubbleClearOfPane: !overlaps(probe.bubble, probe.pane),
      rowHit: probe.rowHit,
      titleHit: probe.titleHit,
      overflowing: probe.overflowing,
      wheel: await wheelOverBubble(page, probe.bubble),
    },
  ];
};

type ChatScroll = { readonly messagesScroll: boolean; readonly paneScroll: boolean; readonly formHit: boolean };

const chatScrollOf = (panel: Locator): Promise<ChatScroll | null> =>
  panel.evaluate((frame, inputSelector) => {
    const messages = frame.querySelector(".chat-messages");
    const pane = frame.querySelector(".split-detail");
    const input = frame.querySelector(inputSelector);
    if (messages === null || pane === null || input === null) return null;
    const { left, top, width, height } = input.getBoundingClientRect();
    return {
      messagesScroll: messages.scrollHeight > messages.clientHeight + 1,
      paneScroll: pane.scrollHeight > pane.clientHeight + 1,
      formHit: document.elementFromPoint(left + width / 2, top + height / 2) === input,
    };
  }, ui(UI_MARKS.chatPaneInput));

const paneCounts = async (panel: Locator): Promise<{ readonly list: number; readonly detail: number; readonly back: number }> => ({
  list: await panel.locator(ui(UI_MARKS.splitList)).count(),
  detail: await panel.locator(ui(UI_MARKS.splitDetail)).count(),
  back: await panel.locator(ui(UI_MARKS.splitBack)).count(),
});

test("te-split: 幅 1280 で、チャット欄が無く、チャットのパネルの右ペインのフォームで送ると偽の CLI に送信が記録され入力が空になる。右ペインより長い会話の履歴は、右ペインではなく履歴の欄がスクロールし、送信の入力欄はスクロールせずに見える。ニュースと通知の行を押すと右ペインに詳細。幅 600 ではチャット欄が在り、ニュースの行で詳細と戻るボタン。幅 1280・900 ではパネルの矩形がペインの矩形の中に在り、幅 600 では右下のボタンがシートの後ろに在り、シートがチャット欄と重ならない", async ({
  launchRoom,
}) => {
  test.setTimeout(FLOW_TIMEOUT_MS);
  const room = await launchRoom({ orca: { question: false, longHistory: true }, store: SPLIT_STORE });
  const { page, problems } = room;
  const chatBar = page.locator(ui(UI_MARKS.chatBar));
  await showRoom(room);
  await waitForLink(room);
  await room.resize(WIDE.width, WIDE.height);
  await expect(chatBar).toHaveCount(0);
  const wideChatBars = await chatBar.count();

  const chat = await openPanel(room, "chat");
  const input = chat.locator(ui(UI_MARKS.chatPaneInput));
  await expect(input).toBeEnabled({ timeout: LINK_WAIT_MS });
  const chatPanes = await paneCounts(chat);
  await expect(chat.locator(".chat-message")).toHaveCount(LONG_HISTORY_COUNT);
  const chatScroll = await settled(page, () => chatScrollOf(chat));
  await input.fill(CHAT_TEXT);
  await chat.locator(ui(UI_MARKS.chatPaneSend)).click();
  await expect.poll(() => room.orca.sent(), { timeout: LINK_WAIT_MS }).toHaveLength(1);
  const sentChats = await room.orca.sent();
  await expect(input).toHaveValue("");
  const inputAfterSend = await input.inputValue();
  await closePanel(room);

  await room.resize(NARROW.width, NARROW.height);
  await expect(chatBar).toBeVisible();
  const narrowChatBars = await chatBar.count();
  const narrowNews = await openPanel(room, "news");
  const listOnly = await paneCounts(narrowNews);
  await narrowNews.locator(".news-item", { hasText: NEWER_NEWS?.title ?? "" }).click();
  const back = narrowNews.locator(ui(UI_MARKS.splitBack));
  await expect(back).toBeVisible();
  const narrowDetail = {
    panes: await paneCounts(narrowNews),
    detailTitle: await narrowNews.locator(`${ui(UI_MARKS.newsDetail)} .news-detail-title`).textContent(),
  };
  await back.click();
  await expect(narrowNews.locator(ui(UI_MARKS.splitList))).toBeVisible();
  const afterBack = await paneCounts(narrowNews);
  await closePanel(room);

  await room.resize(WIDE.width, WIDE.height);
  const news = await openPanel(room, "news");
  const newsDetail = news.locator(ui(UI_MARKS.newsDetail));
  await expect(newsDetail).toContainText(NEWER_NEWS?.title ?? "");
  await news.locator(".news-item", { hasText: OLDER_NEWS?.title ?? "" }).click();
  await expect(newsDetail).toContainText(OLDER_NEWS?.title ?? "");
  const wideNews = {
    panes: await paneCounts(news),
    detailTitle: await newsDetail.locator(".news-detail-title").textContent(),
    pressed: await news.locator('.news-item[aria-pressed="true"] .news-title').allTextContents(),
  };
  await closePanel(room);

  const notices = await openPanel(room, "notices");
  const noticeDetail = notices.locator(ui(UI_MARKS.noticeDetail));
  await expect(noticeDetail).toContainText(NEWER_NOTICE?.title ?? "");
  await notices.locator(ui(UI_MARKS.noticeSelect), { hasText: OLDER_NOTICE?.title ?? "" }).click();
  await expect(noticeDetail).toContainText(OLDER_NOTICE?.title ?? "");
  const wideNotices = {
    panes: await paneCounts(notices),
    detailTitle: await noticeDetail.locator(".notice-detail-title").textContent(),
    pressed: await notices.locator(`${ui(UI_MARKS.noticeSelect)}[aria-pressed="true"] .notice-title`).allTextContents(),
  };
  await closePanel(room);

  const overlapping: string[] = [];
  for (const size of [WIDE, MIDDLE, NARROW]) overlapping.push(...(await placementViolationsAt(room, size)));

  expect({ wideChatBars, chatPanes, chatScroll, sentChats, inputAfterSend, wideNews, wideNotices, narrowChatBars, listOnly, narrowDetail, afterBack, overlapping, problems }).toEqual({
    wideChatBars: 0,
    chatPanes: { list: 1, detail: 1, back: 0 },
    chatScroll: { messagesScroll: true, paneScroll: false, formHit: true },
    sentChats: [{ chatId: ORCA_FIXTURE.homeChat, text: CHAT_TEXT }],
    inputAfterSend: "",
    wideNews: { panes: { list: 1, detail: 1, back: 0 }, detailTitle: OLDER_NEWS?.title, pressed: [OLDER_NEWS?.title] },
    wideNotices: { panes: { list: 1, detail: 1, back: 0 }, detailTitle: OLDER_NOTICE?.title, pressed: [OLDER_NOTICE?.title] },
    narrowChatBars: 1,
    listOnly: { list: 1, detail: 0, back: 0 },
    narrowDetail: { panes: { list: 0, detail: 1, back: 1 }, detailTitle: NEWER_NEWS?.title },
    afterBack: { list: 1, detail: 0, back: 0 },
    overlapping: [],
    problems: [],
  });
});

test("te-split-bubble: 幅 1280・1440・1728・900、高さ 800 で、5 行以上のセリフを出してペインのニュースと通知を開くと、吹き出しの下端は頭の上端より上でペインと重ならず、一覧の先頭の行と詳細の題の中心はそれぞれの要素が受け、吹き出しの上のホイールで吹き出しが流れる。幅 600 のシートでは吹き出しは幕の後ろ", async ({
  launchRoom,
  connectBot,
}) => {
  test.setTimeout(FLOW_TIMEOUT_MS);
  const room = await launchRoom({ orca: { question: false }, store: { ...SPLIT_STORE, settings: { ...SEED_SETTINGS, mcp: { enabled: true } } } });
  const { page, problems } = room;
  await showRoom(room);
  await waitForLink(room);
  const speech = speechOf(await connectBot(room.relayPort, await room.readToken()), SPLIT_OVERFLOW_SPEECH);

  const lines: (readonly [string, boolean])[] = [];
  const found: (readonly [string, Clearance | null])[] = [];
  for (const target of SPEECH_TARGETS) {
    await room.resize(WIDE.width, WIDE.height);
    await openPanel(room, target.id);
    lines.push([LAUNCHER_ITEMS[target.id].title, (await speakOverOpenLine(page, target.openLine, speech)) >= MIN_SPEECH_LINES]);
    for (const size of SPEECH_SIZES) {
      await room.resize(size.width, size.height);
      found.push(await clearanceAt(page, size, target));
    }
    await closePanel(room);
  }
  await room.resize(NARROW.width, NARROW.height);
  const sheet = await sheetFrontOn(room, "news");

  expect({ lines: Object.fromEntries(lines), found: Object.fromEntries(found), sheet, problems }).toEqual({
    lines: Object.fromEntries(SPEECH_TARGETS.map((target) => [LAUNCHER_ITEMS[target.id].title, true])),
    found: Object.fromEntries(
      SPEECH_TARGETS.flatMap((target) => SPEECH_SIZES.map((size) => [`幅 ${size.width} ${LAUNCHER_ITEMS[target.id].title}`, expectedClearance(size)] as const)),
    ),
    sheet: { overlapsPanel: false, front: "backdrop", closeReceives: true },
    problems: [],
  });
});

test("te-glass: 幅 1280 でニュースのパネルの getComputedStyle の背景が rgba(255, 252, 248, 0.56)、設定のパネルは rgba(255, 253, 250, 0.91)", async ({ launchRoom }) => {
  const room = await launchRoom({ store: { news: SPLIT_NEWS } });
  const { problems } = room;
  await showRoom(room);
  await room.resize(WIDE.width, WIDE.height);
  const backgroundOf = (panel: Locator): Promise<string> => panel.evaluate((element) => getComputedStyle(element).backgroundColor);

  const news = await openPanel(room, "news");
  const bg = await backgroundOf(news);
  await closePanel(room);
  const settings = await openPanel(room, "settings");
  const settingsBg = await backgroundOf(settings);

  expect(bg).toBe("rgba(255, 252, 248, 0.56)");
  expect({ settingsBg, problems }).toEqual({ settingsBg: "rgba(255, 253, 250, 0.91)", problems: [] });
});
