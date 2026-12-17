import type { Locator, Page } from "@playwright/test";
import { HUD_LAYOUT, LAUNCHER_ITEMS, UI_MARKS } from "../../src/contract/types";
import type { PanelId } from "../../src/contract/types";
import { ORCA_FIXTURE } from "./helpers/fake-orca";
import { LINK_WAIT_MS, closePanel, openPanel, showRoom, waitForLink } from "./helpers/flow";
import { overlapsWith, rectOf, settled } from "./helpers/layout-probe";
import { expect, test, ui } from "./helpers/room";
import type { Room } from "./helpers/room";
import { SPLIT_NEWS, SPLIT_NOTICES, SPLIT_STORE } from "./helpers/split-fixture";

type Size = { readonly width: number; readonly height: number };

const WIDE: Size = { width: 1280, height: 800 };
const MIDDLE: Size = { width: 900, height: 800 };
const NARROW: Size = { width: 600, height: 800 };
const SPLIT_IDS: readonly PanelId[] = ["chat", "news", "notices"];
const CHAT_TEXT = "こんにちは";
const FLOW_TIMEOUT_MS = 180000;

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
  const { panel, fab, bar } = await settled(page, async () => ({
    panel: await rectOf(page, ui(UI_MARKS.panel)),
    fab: await rectOf(page, ui(UI_MARKS.launcherHandle)),
    bar: await rectOf(page, ui(UI_MARKS.chatBar)),
  }));
  const behind = await fabBehindSheet(page);
  const sheet = [
    ...(bar === null ? [`${where}: チャット欄が無い`] : []),
    ...overlapsWith(where, ["パネル", panel], [["チャット欄", bar]]),
    ...(behind ? [] : [`${where}: 右下のボタンがシートの後ろに無い`]),
  ];
  return [
    ...(panel === null ? [`${where}: パネルが無い`] : []),
    ...(fab === null ? [`${where}: 右下のボタンが無い`] : []),
    ...(size.width >= HUD_LAYOUT.narrowBelowPx ? overlapsWith(where, ["パネル", panel], [["右下のボタン", fab]]) : sheet),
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

type BubbleHits = {
  readonly overlapsPanel: boolean;
  readonly front: Front;
  readonly panelReceives: boolean;
  readonly closeReceives: boolean;
};

const bubbleHits = (page: Page): Promise<BubbleHits | null> =>
  page.evaluate(
    ({ bubbleSelector, panelSelector, closeSelector, backdropSelector }) => {
      const bubble = document.querySelector<HTMLElement>(bubbleSelector);
      const panel = document.querySelector(panelSelector);
      const close = document.querySelector(closeSelector);
      if (bubble === null || panel === null || close === null) return null;
      const b = bubble.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      const c = close.getBoundingClientRect();
      const left = Math.max(b.left, p.left);
      const right = Math.min(b.right, p.right);
      const top = Math.max(b.top, p.top);
      const bottom = Math.min(b.bottom, p.bottom);
      const overlapsPanel = right > left && bottom > top;
      const x = overlapsPanel ? (left + right) / 2 : b.left + b.width / 2;
      const y = overlapsPanel ? (top + bottom) / 2 : b.top + b.height / 2;
      const isIn = (element: Element | null, selector: string): boolean => (element?.closest(selector) ?? null) !== null;
      const receiver = document.elementFromPoint(x, y);
      const inlinePointer = bubble.style.pointerEvents;
      bubble.style.pointerEvents = "auto";
      const painted = document.elementFromPoint(x, y);
      bubble.style.pointerEvents = inlinePointer;
      const front: Front = isIn(painted, bubbleSelector) ? "bubble" : isIn(painted, panelSelector) ? "panel" : isIn(painted, backdropSelector) ? "backdrop" : "other";
      return {
        overlapsPanel,
        front,
        panelReceives: isIn(receiver, panelSelector),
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

const bubbleHitsOn = async (room: Room, size: Size, id: PanelId): Promise<readonly [string, BubbleHits | null]> => {
  const { page } = room;
  await openPanel(room, id);
  await expect(page.locator(ui(UI_MARKS.bubble))).toBeVisible();
  const hits = await settled(page, () => bubbleHits(page));
  await closePanel(room);
  return [`幅 ${size.width} ${LAUNCHER_ITEMS[id].title}`, hits];
};

const paneCounts = async (panel: Locator): Promise<{ readonly list: number; readonly detail: number; readonly back: number }> => ({
  list: await panel.locator(ui(UI_MARKS.splitList)).count(),
  detail: await panel.locator(ui(UI_MARKS.splitDetail)).count(),
  back: await panel.locator(ui(UI_MARKS.splitBack)).count(),
});

test("te-split: 幅 1280 で、チャット欄が無く、チャットのパネルの右ペインのフォームで送ると偽の CLI に送信が記録され入力が空になる。ニュースと通知の行を押すと右ペインに詳細。幅 600 ではチャット欄が在り、ニュースの行で詳細と戻るボタン。幅 1280・900 ではパネルが右下のボタンと重ならず、幅 600 では右下のボタンがシートの後ろに在り、シートがチャット欄と重ならない", async ({
  launchRoom,
}) => {
  test.setTimeout(FLOW_TIMEOUT_MS);
  const room = await launchRoom({ orca: { question: false }, store: SPLIT_STORE });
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

  expect({ wideChatBars, chatPanes, sentChats, inputAfterSend, wideNews, wideNotices, narrowChatBars, listOnly, narrowDetail, afterBack, overlapping, problems }).toEqual({
    wideChatBars: 0,
    chatPanes: { list: 1, detail: 1, back: 0 },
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

test("te-split-bubble: 幅 1280・900 で 2 ペインのパネルを開くと、吹き出しはパネルと重なる部分でパネルより手前に描かれ、その部分の押下はパネルが受け、閉じるボタンは押せる。幅 600 のシートでは吹き出しは幕の後ろ", async ({
  launchRoom,
}) => {
  test.setTimeout(FLOW_TIMEOUT_MS);
  const room = await launchRoom({ orca: { question: false }, store: SPLIT_STORE });
  const { problems } = room;
  await showRoom(room);
  await waitForLink(room);

  const found: (readonly [string, BubbleHits | null])[] = [];
  for (const size of [WIDE, MIDDLE]) {
    await room.resize(size.width, size.height);
    for (const id of SPLIT_IDS) found.push(await bubbleHitsOn(room, size, id));
  }
  await room.resize(NARROW.width, NARROW.height);
  found.push(await bubbleHitsOn(room, NARROW, "news"));

  const front: BubbleHits = { overlapsPanel: true, front: "bubble", panelReceives: true, closeReceives: true };
  const sheet: BubbleHits = { overlapsPanel: false, front: "backdrop", panelReceives: false, closeReceives: true };
  expect({ found: Object.fromEntries(found), problems }).toEqual({
    found: Object.fromEntries([
      ...[WIDE, MIDDLE].flatMap((size) => SPLIT_IDS.map((id) => [`幅 ${size.width} ${LAUNCHER_ITEMS[id].title}`, front] as const)),
      [`幅 ${NARROW.width} ${LAUNCHER_ITEMS.news.title}`, sheet] as const,
    ]),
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
