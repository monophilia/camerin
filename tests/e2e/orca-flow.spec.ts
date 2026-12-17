import type { Locator } from "@playwright/test";
import { LAUNCHER_ITEMS, MCP, ORCA_ONLY_UI, RELAY, UI_MARKS } from "../../src/contract/types";
import type { McpToolInputs, OrcaItem } from "../../src/contract/types";
import { STACK_TOGGLE, closePanel, expandItemStack, openPane, openPanel, openSettingsTab, showRoom, waitForLink } from "./helpers/flow";
import { captureLayouts } from "./helpers/layout-shots";
import { SEED_SETTINGS, expect, test, ui } from "./helpers/room";

const ITEM: OrcaItem = {
  number: 7,
  title: "ロゴの案を決める",
  description: "候補の中から 1 案を選ぶ",
  doneMeans: "案が 1 つに決まっている",
  status: "needs-you",
  chatId: null,
  updatedAt: "2026-12-15T09:00:00+09:00",
};

const QUESTION: McpToolInputs["ask_question"] = {
  id: "q1",
  itemNumber: ITEM.number,
  text: "どちらの案にしますか？",
  options: [
    { label: "案 A", detail: null },
    { label: "案 B", detail: "落ち着いた配色" },
  ],
  recommended: 0,
  multi: false,
  allowFreeText: false,
};

const ORCA_TABS = ["tasks", "notices", "chat"] as const;
const READY_WAIT_MS = 15000;

test("te-orca-flow: 未接続では Orca の UI が 0 件で、設定から MCP を有効にして接続するとペインに tasks・notices・chat のタブと質問カードが出て、回答できる", async ({
  launchRoom,
  connectBot,
}) => {
  const room = await launchRoom();
  const { page, openManually, windowCalls, readToken, problems, relayPort: port } = room;
  const orcaTabs = ORCA_TABS.map((id) => page.locator(ui(`${UI_MARKS.paneTabPrefix}${id}`)));
  const panel = page.locator(ui(UI_MARKS.panel));
  const stack = page.locator(ui("item-stack"));
  const questionCard = page.locator(ui("question-card"));
  const orcaUiCount = async (): Promise<number> =>
    (await Promise.all(ORCA_ONLY_UI.map((mark) => page.locator(ui(mark)).count()))).reduce((sum, count) => sum + count, 0);

  await openManually();
  await expect.poll(windowCalls).toEqual({ showWindow: [{ focus: true }], hideWindow: [] });
  await expect(page.locator(ui(`${UI_MARKS.paneTabPrefix}news`))).toBeVisible();
  expect(await orcaUiCount()).toBe(0);
  for (const tab of orcaTabs.filter((_, index) => ORCA_TABS[index] !== "chat")) await expect(tab).toHaveCount(0);
  await expect(page.locator(ui(`${UI_MARKS.paneTabPrefix}chat`))).toBeVisible();

  await openSettingsTab(room, "mcp");
  await expect(panel).toHaveAccessibleName(LAUNCHER_ITEMS.settings.title);
  await panel.locator('input[name="mcp-enabled"]').check();
  await panel.locator('button[name="save"]').click();
  const mcpAuthorization = { authorization: `Bearer ${await readToken()}` };
  await expect
    .poll(
      () => fetch(`http://${RELAY.defaultHost}:${port}${RELAY.mcpPath}`, { headers: mcpAuthorization }).then((response) => response.status, () => 0),
      { timeout: READY_WAIT_MS },
    )
    .not.toBe(404);
  await closePanel(room);
  const before = await orcaUiCount();

  const bot = await connectBot(port, await readToken());
  await openPane(room);
  for (const tab of orcaTabs) await expect(tab).toBeVisible();
  const launchersShown = (await Promise.all(orcaTabs.map((tab) => tab.isVisible()))).every(Boolean);

  await bot.call("sync_items", { items: [ITEM] });
  await bot.call("ask_question", QUESTION);
  const toggle = page.locator(ui(STACK_TOGGLE));
  await expect(stack).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(questionCard).toBeHidden();
  await expandItemStack(room);
  await expect(questionCard).toContainText(QUESTION.text);
  const cardShown = (await stack.isVisible()) && ((await questionCard.textContent()) ?? "").includes(QUESTION.text);

  await captureLayouts(room, "orca", { connected: true });
  await expandItemStack(room);

  await questionCard.locator('input[name="option"][value="0"]').check();
  await questionCard.locator('button[name="answer"]').click();

  await expect
    .poll(async () => (await bot.call("pull_outbox", { limit: MCP.pullOutboxMax })).entries.length, { timeout: READY_WAIT_MS })
    .toBe(1);
  const pulled = await bot.call("pull_outbox", { limit: MCP.pullOutboxMax });
  const pulledAnswers = pulled.entries.map((entry) => (entry.kind === "answer" ? [entry.kind, entry.questionId, entry.selected] : [entry.kind]));
  expect(pulledAnswers).toEqual([["answer", "q1", [0]]]);

  expect(await bot.call("ack_outbox", { ids: pulled.entries.map((entry) => entry.id) })).toEqual({ acked: 1 });
  await expect(questionCard).toHaveCount(0);
  const remaining = (await bot.call("pull_outbox", { limit: MCP.pullOutboxMax })).entries;
  expect(remaining).toEqual([]);

  expect({ before, afterConnect: launchersShown && cardShown, answered: pulledAnswers.length === 1 && remaining.length === 0, problems }).toEqual({
    before: 0,
    afterConnect: true,
    answered: true,
    problems: [],
  });
});

const LONG_TITLE = "長い題の item で、状態のラベルが縦に潰れずに 1 行で読めることを確かめるための、説明の多い題です。";
const LONG_QUESTION = "質問の背景を説明する長い文です。".repeat(12);
const STACK_ITEMS: readonly OrcaItem[] = Array.from({ length: 6 }, (_, index) => ({
  ...ITEM,
  number: 10 + index,
  title: index === 0 ? LONG_TITLE : `進行中の作業 ${index}`,
  status: index === 0 ? "needs-you" : "in-progress",
}));
const QUESTION_ITEM = STACK_ITEMS[1]?.number ?? null;
const linesOf = (locator: Locator): Promise<number> =>
  locator.evaluate((element) => {
    const probe = element.cloneNode(false);
    if (!(probe instanceof HTMLElement)) return Number.NaN;
    probe.replaceChildren("あ");
    element.after(probe);
    const linePx = probe.getBoundingClientRect().height;
    probe.remove();
    return Math.round(element.getBoundingClientRect().height / linePx);
  });

test("te-item-stack-chip: item と質問が届いても既定は畳んだチップだけで、開くと一覧が流れ、長い質問文は続きを読め、状態のラベルは 1 行、Escape で畳む", async ({
  launchRoom,
  connectBot,
}) => {
  const room = await launchRoom({ store: { settings: { ...SEED_SETTINGS, mcp: { enabled: true } } } });
  const { page, readToken, problems, relayPort: port } = room;
  const toggle = page.locator(ui(STACK_TOGGLE));
  const list = page.locator(".stack-list");
  const longBody = page.locator('[data-question-id="q-long"] .question-body');

  await showRoom(room);
  await room.resize(1280, 800);
  const mcpAuthorization = { authorization: `Bearer ${await readToken()}` };
  await expect
    .poll(
      () => fetch(`http://${RELAY.defaultHost}:${port}${RELAY.mcpPath}`, { headers: mcpAuthorization }).then((response) => response.status, () => 0),
      { timeout: READY_WAIT_MS },
    )
    .not.toBe(404);
  const bot = await connectBot(port, await readToken());
  await bot.call("sync_items", { items: [...STACK_ITEMS] });
  await expect(toggle).toContainText("要確認 1 件");
  await bot.call("ask_question", { ...QUESTION, id: "q-long", itemNumber: QUESTION_ITEM, text: LONG_QUESTION });
  await expect(toggle).toContainText("要確認 2 件");
  const collapsed = { expanded: await toggle.getAttribute("aria-expanded"), listHidden: await list.isHidden() };

  await toggle.click();
  await expect(list).toBeVisible();
  const scroll = await list.evaluate((element) => {
    const before = element.scrollTop;
    element.scrollTop = element.scrollHeight;
    return { overflows: element.scrollHeight > element.clientHeight, moved: element.scrollTop > before, top: element.getBoundingClientRect().top };
  });
  const clippedCards = await page.locator(".stack-card").evaluateAll((cards) => cards.filter((card) => card.scrollHeight > card.clientHeight + 1).length);
  const statusLines = await linesOf(page.locator('.stack-card[data-status="needs-you"] .card-status'));

  await longBody.scrollIntoViewIfNeeded();
  const clampedLines = await linesOf(longBody);
  await page.locator('[data-question-id="q-long"] .question-more').click();
  await expect(page.locator('[data-question-id="q-long"] .question-text')).toHaveAttribute("data-clamped", "false");
  const openedLines = await linesOf(longBody);

  await page.keyboard.press("Escape");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(list).toBeHidden();

  expect({
    collapsed,
    scroll: { overflows: scroll.overflows, moved: scroll.moved, insideWindow: scroll.top >= 0 },
    clippedCards,
    statusLines,
    clampedLines,
    openedMore: openedLines > clampedLines,
    problems,
  }).toEqual({
    collapsed: { expanded: "false", listHidden: true },
    scroll: { overflows: true, moved: true, insideWindow: true },
    clippedCards: 0,
    statusLines: 1,
    clampedLines: 3,
    openedMore: true,
    problems: [],
  });
});

const MCP_LINE = "MCP から";
const MCP_NOTICE = "MCP の通知";
const MCP_NEWS = "MCP のニュース";
const SPEECH_WAIT_MS = 30000;

test("te-mcp-coexist: CLI の連携中も、MCP の speak・notify・add_news は成功し、吹き出し・通知・ニュースに出る", async ({ launchRoom, connectBot }) => {
  test.setTimeout(120000);
  const room = await launchRoom({ orca: { question: false }, store: { settings: { ...SEED_SETTINGS, mcp: { enabled: true } } } });
  const { page, readToken, problems, relayPort: port } = room;
  const bubble = page.locator(ui(UI_MARKS.bubble));

  await showRoom(room);
  await waitForLink(room);
  const mcpAuthorization = { authorization: `Bearer ${await readToken()}` };
  await expect
    .poll(
      () => fetch(`http://${RELAY.defaultHost}:${port}${RELAY.mcpPath}`, { headers: mcpAuthorization }).then((response) => response.status, () => 0),
      { timeout: READY_WAIT_MS },
    )
    .not.toBe(404);

  const bot = await connectBot(port, await readToken());
  const spoken = await bot.call("speak", { text: MCP_LINE, expression: "happy" });
  await expect(bubble).toHaveText(MCP_LINE, { timeout: SPEECH_WAIT_MS });
  const bubbleText = await bubble.textContent();
  const notified = await bot.call("notify", { kind: "info", title: MCP_NOTICE, body: null, itemNumber: null, speak: false });
  const added = await bot.call("add_news", { title: MCP_NEWS, summary: null, url: null, tag: "MCP", reactionText: null });

  const notices = await openPanel(room, "notices");
  await expect(notices.locator(".notice-title")).toHaveText([MCP_NOTICE]);
  const noticeCount = await notices.locator(".notice-row").count();
  await closePanel(room);
  const news = await openPanel(room, "news");
  await expect(news.locator(".news-title")).toHaveText([MCP_NEWS]);
  const newsCount = await news.locator(".news-title").count();

  expect({
    bubble: bubbleText,
    notices: noticeCount,
    news: newsCount,
    accepted: [spoken.outcome.length > 0, notified.id.length > 0, added.id.length > 0],
    problems,
  }).toEqual({ bubble: MCP_LINE, notices: 1, news: 1, accepted: [true, true, true], problems: [] });
});
